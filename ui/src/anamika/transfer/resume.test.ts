import { describe, expect, test } from "bun:test";
import { blockId, blockListXml, putObjectInBlocks, LinkExpiredError } from "./blobUpload";
import { makeObjectSink, resumeFrom } from "./objectSink";
import { memoryProgressStore, newRecord, planDigest, serialWriter, type ObjectProgress } from "./uploadProgress";
import { buildManifest, planBundle, sealBundle, type PrepInput } from "../prep/bundlePrep";
import { aad, deriveBundleKeys, openObject, partName } from "../bundle/bundleCrypto";
import { resumeUpload, submitJob, type UploadFn } from "../jobFlow";
import { AoError } from "../ao/aoClient";

/** A fake container: Put Blob, Put Block, Put Block List, with 403 for a bad sig. */
function fakeBlob(opts: { failAfter?: number; expire?: () => boolean } = {}) {
	const ctl = opts;
	const blobs = new Map<string, Uint8Array>();
	const staged = new Map<string, Map<string, Uint8Array>>();
	const calls = { block: 0, list: 0, whole: 0 };
	let n = 0;
	const put = async (url: string, body: Uint8Array) => {
		if (ctl.expire?.()) throw new LinkExpiredError();
		if (ctl.failAfter !== undefined && n++ >= ctl.failAfter) throw new Error("connection lost");
		const u = new URL(url);
		const key = u.pathname;
		const comp = u.searchParams.get("comp");
		if (comp === "block") {
			calls.block++;
			const m = staged.get(key) ?? new Map();
			m.set(u.searchParams.get("blockid")!, body.slice());
			staged.set(key, m);
		} else if (comp === "blocklist") {
			calls.list++;
			const ids = [...new TextDecoder().decode(body).matchAll(/<Latest>(.*?)<\/Latest>/g)].map((x) => x[1]);
			const parts = ids.map((id) => staged.get(key)?.get(id));
			if (parts.some((p) => !p)) throw new Error("block list names a block that was never put");
			const out = new Uint8Array(parts.reduce((a, p) => a + p!.length, 0));
			let o = 0;
			for (const p of parts) { out.set(p!, o); o += p!.length; }
			blobs.set(key, out);
		} else {
			calls.whole++;
			blobs.set(key, body.slice());
		}
	};
	return { blobs, put, calls, ctl };
}

const SAS = "https://acct.blob.core.windows.net/c/staging/job-abc123?sv=1&sig=abc";
const JOB = "job-abc123";

function csv(n: number) {
	let s = "id,note\n";
	for (let i = 0; i < n; i++) s += `${i},line number ${i} with some padding to make parts bigger\n`;
	return s;
}
const rowsInput = (n = 200): PrepInput => ({ kind: "rows", sourceFormat: "csv", tables: [{ name: "t", blob: new Blob([csv(n)]) }] });

describe("blocks", () => {
	test("ids are same-length base64; the list names every block in order", () => {
		expect(blockId(3)).toBe(btoa("000003"));
		expect(blockId(12).length).toBe(blockId(0).length);
		expect(blockListXml(2)).toBe(`<?xml version="1.0" encoding="utf-8"?><BlockList><Latest>${blockId(0)}</Latest><Latest>${blockId(1)}</Latest></BlockList>`);
	});
	test("done blocks are skipped, the list still names all of them", async () => {
		const f = fakeBlob();
		const body = new Uint8Array(10).map((_, i) => i);
		// Block 0 is already in Blob from an earlier run.
		await f.put(SAS + "&comp=block&blockid=" + encodeURIComponent(blockId(0)), body.subarray(0, 4));
		const before = f.calls.block;
		await putObjectInBlocks(SAS, body, { blockSize: 4, done: new Set([0]), put: f.put });
		expect(f.calls.block - before).toBe(2); // blocks 1 and 2 only
		expect([...f.blobs.get("/c/staging/job-abc123")!]).toEqual([...body]);
	});
	test("a whole object assembles from blocks and reads back identical", async () => {
		const f = fakeBlob();
		const body = new Uint8Array(1000).map((_, i) => (i * 7) & 255);
		await putObjectInBlocks(SAS, body, { blockSize: 300, put: f.put });
		expect(f.calls).toEqual({ block: 4, list: 1, whole: 0 });
		expect([...f.blobs.get("/c/staging/job-abc123")!]).toEqual([...body]);
	});
});

describe("resuming the sealing", () => {
	async function setup() {
		const input = rowsInput();
		const plan = await planBundle(input);
		const manifest = buildManifest(plan, { jobId: JOB, application: "kanon", config: {} });
		const keys = await deriveBundleKeys(new Uint8Array(32).fill(7));
		return { input, plan, manifest, keys };
	}

	test("an interrupted run, resumed from its records, completes with fewer blocks and every part opens", async () => {
		const { input, plan, manifest, keys } = await setup();
		const store = fakeBlob({ failAfter: 40 });
		const progress: Record<string, ObjectProgress> = {};
		const report = (p: ObjectProgress) => void (progress[p.name] = p);
		const sink = () => makeObjectSink({ uploadUrl: SAS, progress, report, put: store.put, blockSize: 64 });

		// First run dies inside the second part.
		await expect(sealBundle(input, plan, manifest, keys, sink())).rejects.toThrow("connection lost");
		expect(Object.values(progress).filter((p) => p.committed).length).toBeGreaterThan(0);
		expect(Object.values(progress).some((p) => !p.committed && p.blocksDone.length > 0)).toBe(true); // died with blocks already in Blob
		const blocksFirst = store.calls.block;

		// Same container, the records, a working connection.
		store.ctl.failAfter = undefined;
		const uploaded = await sealBundle(input, plan, manifest, keys, sink(), undefined, undefined, resumeFrom(progress));
		expect(uploaded.length).toBe(plan.partCount + 1);
		const totalBlocks = [...store.blobs.values()].reduce((a, b) => a + Math.ceil(b.length / 64), 0);
		expect(store.calls.block).toBeLessThan(blocksFirst + totalBlocks); // something was not re-sent

		for (let n = 0; n < plan.partCount; n++) {
			await openObject(keys.input, aad.input(JOB, n, plan.partCount), store.blobs.get(`/c/staging/${JOB}/${partName(n)}`)!);
		}
		const m = JSON.parse(new TextDecoder().decode(await openObject(keys.manifest, aad.manifest(JOB), store.blobs.get(`/c/staging/${JOB}/manifest.enc`)!)));
		expect(m.job_id).toBe(JOB);
		for (const o of uploaded) expect(store.blobs.get(`/c/staging/${JOB}/${o.name}`)!.length).toBe(o.bytes);
	});

	test("the half-sent object re-seals to the same bytes, so its recorded blocks are still valid", async () => {
		const { input, plan, manifest, keys } = await setup();
		const first: Record<string, Uint8Array> = {};
		const progress: Record<string, ObjectProgress> = {};
		const stop = new Error("stop");
		await expect(sealBundle(input, plan, manifest, keys, async (o) => {
			first[o.name] = o.object;
			progress[o.name] = { name: o.name, nonce: Array.from(o.object.subarray(5, 17)), blockSize: 64, blocksDone: [0] };
			throw stop;
		})).rejects.toBe(stop);
		const second: Record<string, Uint8Array> = {};
		await sealBundle(input, plan, manifest, keys, async (o) => void (second[o.name] ??= o.object), undefined, undefined, resumeFrom(progress));
		const name = partName(0);
		expect([...second[name]]).toEqual([...first[name]]);
		// An object never started gets a fresh nonce.
		expect([...second[partName(1)].subarray(5, 17)]).not.toEqual([...first[name].subarray(5, 17)]);
	});

	test("blocks recorded under another nonce are not trusted", async () => {
		const sent: string[] = [];
		const sink = makeObjectSink({
			uploadUrl: SAS, blockSize: 4, report: () => {},
			progress: { "part-00000.enc": { name: "part-00000.enc", nonce: Array(12).fill(9), blockSize: 4, blocksDone: [0, 1, 2] } },
			put: async (u) => void sent.push(new URL(u).searchParams.get("comp") + ":" + (new URL(u).searchParams.get("blockid") ?? "")),
		});
		const object = new Uint8Array(5 + 12 + 8).fill(1); // nonce bytes are all 1, not 9
		await sink({ name: "part-00000.enc", object, sha256: "0".repeat(64) });
		expect(sent.filter((s) => s.startsWith("block:")).length).toBe(Math.ceil(object.length / 4)); // all of them again
	});
});

describe("progress records", () => {
	test("plan digest changes when any data changes, not with the job", async () => {
		const a = await planDigest(await planBundle(rowsInput(50)));
		expect(await planDigest(await planBundle(rowsInput(50)))).toBe(a);
		expect(await planDigest(await planBundle(rowsInput(51)))).not.toBe(a);
	});
	test("the serial writer keeps the latest record per object, in order", async () => {
		const store = memoryProgressStore();
		const keys = await deriveBundleKeys(new Uint8Array(32));
		const rec = newRecord({ jobId: JOB, application: "kanon", confidential: true, manifest: {} as any, planDigest: "d", keys, label: "x", folder: false });
		const w = serialWriter(store, rec);
		w.update({ name: "a", nonce: [1], blockSize: 4, blocksDone: [0] });
		w.update({ name: "a", nonce: [1], blockSize: 4, blocksDone: [0, 1] });
		await w.flush();
		expect(store.rows.get(JOB)!.objects.a.blocksDone).toEqual([0, 1]);
		// The raw K_user is not part of a record: only derived, non-extractable handles.
		expect(Object.keys(store.rows.get(JOB)!)).not.toContain("kUser");
		expect(store.rows.get(JOB)!.keys.input.extractable).toBe(false);
	});
});

describe("submit and resume", () => {
	function ao(over: Record<string, unknown> = {}) {
		const log: string[] = [];
		return {
			log,
			ao: {
				createJob: async () => ({ job_id: JOB, state: "CREATED", confidential: true, upload_url: SAS }),
				sendJobKey: async () => { log.push("key"); return {} as any; },
				uploaded: async (_: string, o: any) => { log.push(`uploaded:${o.length}`); },
				saveKey: async () => ({}) as any,
				uploadUrl: async () => { log.push("fresh-url"); return { upload_url: SAS.replace("sig=abc", "sig=new") }; },
				...over,
			} as any,
		};
	}

	test("a reload mid-upload leaves a record; resume refuses other data, then finishes without a new key", async () => {
		const input = rowsInput(); const plan = await planBundle(input);
		const store = memoryProgressStore();
		const f = ao();
		const cb = fakeBlob({ failAfter: 40 });
		const upload: UploadFn = (a) => sealBundle(a.input, a.plan, a.manifest, a.keys, makeObjectSink({ uploadUrl: a.uploadUrl, progress: a.progress, report: (p) => a.onObject?.(p), put: cb.put, blockSize: 64 }), undefined, undefined, resumeFrom(a.progress));
		await expect(submitJob({ ao: f.ao, input, plan, application: "kanon", config: {}, progressStore: store, upload })).rejects.toThrow("connection lost");
		expect(f.log).toEqual(["key"]);
		const rec = (await store.get(JOB))!;
		expect(Object.values(rec.objects).some((o) => o.committed)).toBe(true);

		// Different data: refused before anything is sent.
		const other = rowsInput(40);
		await expect(resumeUpload({ ao: f.ao, record: rec, input: other, plan: await planBundle(other), progressStore: store, upload })).rejects.toThrow("not the files");
		expect(f.log).toEqual(["key"]);

		cb.ctl.failAfter = undefined;
		const cb2 = cb;
		const upload2: UploadFn = (a) => sealBundle(a.input, a.plan, a.manifest, a.keys, makeObjectSink({ uploadUrl: a.uploadUrl, progress: a.progress, report: (p) => a.onObject?.(p), put: cb2.put, blockSize: 64 }), undefined, undefined, resumeFrom(a.progress));
		const done = await resumeUpload({ ao: f.ao, record: rec, input, plan, progressStore: store, upload: upload2 });
		expect(f.log).toEqual(["key", "fresh-url", `uploaded:${plan.partCount + 1}`]); // no second key hand-off
		expect(done.jobId).toBe(JOB);
		expect(await store.get(JOB)).toBeUndefined();
		// Every object is in Blob and opens.
		expect(cb2.blobs.size).toBe(plan.partCount + 1);
	});

	test("an expired link mid-upload is replaced and the upload carries on", async () => {
		const input = rowsInput(); const plan = await planBundle(input);
		const store = memoryProgressStore();
		const f = ao();
		let calls = 0;
		const cb = fakeBlob({ expire: () => ++calls === 5 });
		const urls: string[] = [];
		const upload: UploadFn = (a) => { urls.push(a.uploadUrl); return sealBundle(a.input, a.plan, a.manifest, a.keys, makeObjectSink({ uploadUrl: a.uploadUrl, progress: a.progress, report: (p) => a.onObject?.(p), put: cb.put, blockSize: 64 }), undefined, undefined, resumeFrom(a.progress)); };
		await submitJob({ ao: f.ao, input, plan, application: "kanon", config: {}, progressStore: store, upload });
		expect(urls.length).toBe(2);
		expect(urls[1]).toContain("sig=new");
		expect(f.log).toEqual(["key", "fresh-url", `uploaded:${plan.partCount + 1}`]);
	});

	test("a 409 from the upload route (job past CREATED) is explained instead of looping", async () => {
		const input = rowsInput(); const plan = await planBundle(input);
		const f = ao({ uploadUrl: async () => { throw new AoError(409, "HTTP_409", "state"); } });
		const cb = fakeBlob({ expire: () => true });
		const upload: UploadFn = (a) => sealBundle(a.input, a.plan, a.manifest, a.keys, makeObjectSink({ uploadUrl: a.uploadUrl, report: () => {}, put: cb.put, blockSize: 64 }));
		await expect(submitJob({ ao: f.ao, input, plan, application: "kanon", config: {}, progressStore: memoryProgressStore(), upload })).rejects.toThrow("no longer take uploads");
	});
});

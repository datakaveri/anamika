import { describe, expect, test } from "bun:test";
import { childUrl } from "./blobUpload";
import { downloadResult } from "./download";
import { aad, deriveBundleKeys, partName, sealObject, sha256Hex } from "../bundle/bundleCrypto";
import { canonicalJson, type BundleManifest } from "../bundle/manifest";
import * as XLSX from "xlsx";

const JOB = "job-abc123";
const SAS = "https://acct.blob.core.windows.net/c/staging/job-abc123/apply?sv=1&sig=abc";
const enc = (s: string) => new TextEncoder().encode(s);

test("childUrl splits at ? and appends the object name", () => {
	expect(childUrl("https://a/c/staging/j?sv=1&sig=x", "part-00001.enc")).toBe("https://a/c/staging/j/part-00001.enc?sv=1&sig=x");
	expect(childUrl("https://a/c/staging/j/?sig=x", "a b/c.enc")).toBe("https://a/c/staging/j/a%20b/c.enc?sig=x");
	expect(childUrl("https://a/c/staging/j", "m.enc")).toBe("https://a/c/staging/j/m.enc");
});

/** A fake apply/ directory: parts sealed under k_output, summary under k_summary. */
async function store(kUser: Uint8Array, parts: string[], summaryFor: (digests: string[]) => any, o: { swap?: boolean; tamperSummary?: boolean } = {}) {
	const keys = await deriveBundleKeys(kUser);
	const N = parts.length;
	const files = new Map<string, Uint8Array>();
	for (let n = 0; n < N; n++) files.set(`/c/staging/${JOB}/apply/${partName(n)}`, await sealObject(keys.output, aad.output(JOB, n, N), enc(parts[n])));
	if (o.swap) {
		const a = `/c/staging/${JOB}/apply/${partName(0)}`, b = `/c/staging/${JOB}/apply/${partName(1)}`;
		const t = files.get(a)!; files.set(a, files.get(b)!); files.set(b, t);
	}
	const digests = await Promise.all(parts.map((p) => sha256Hex(enc(p))));
	const summary = { summary_version: 1, job_id: JOB, part_count: N, ...summaryFor(digests) };
	files.set(`/c/staging/${JOB}/apply/summary.enc`, await sealObject(keys.summary, aad.applySummary(o.tamperSummary ? "other-job" : JOB), enc(canonicalJson(summary))));
	let heads = 0;
	const fetchImpl = (async (url: string, init?: RequestInit) => {
		if (init?.method === "HEAD") heads++;
		const u = new URL(url);
		if (u.searchParams.get("sig") !== "abc") return new Response(null, { status: 403 });
		const b = files.get(u.pathname);
		return b ? new Response(b as BodyInit) : new Response(null, { status: 404 });
	}) as any;
	return { keys, fetchImpl, heads: () => heads };
}

const manifest = (over: Partial<BundleManifest> = {}): BundleManifest => ({
	bundle_version: 1, job_id: JOB, application: "kanon", kind: "rows", source_format: "csv", part_count: 2, config: {},
	tables: [{ name: "t", header: ["a", "b"], parts: [] }], ...over,
});
const rowsSummary = (parts: string[]) => (d: string[]) => ({
	kind: "rows", k: 5, rows_in: 4, rows_out: 3, suppressed: 1,
	tables: [{ name: "t", header: ["a", "b"], parts: parts.map((p, i) => ({ part: i, rows: 1, plaintext_bytes: enc(p).length, plaintext_sha256: d[i] })) }],
});

describe("download", () => {
	test("csv: N comes from the summary (no probing), digests checked, header prepended, stats returned", async () => {
		const parts = ["1,x\n", "2,y\n", "3,z\n"];
		const s = await store(new Uint8Array(32).fill(1), parts, rowsSummary(parts));
		const r = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, manifest: manifest(), fetchImpl: s.fetchImpl });
		expect(await r.blob!.text()).toBe("a,b\n1,x\n2,y\n3,z\n");
		expect(r.partCount).toBe(3);
		expect(r.stats).toMatchObject({ k: 5, rows_in: 4, rows_out: 3, suppressed: 1 });
		expect(s.heads()).toBe(0);
	});
	test("xlsx in -> xlsx out, one sheet per table", async () => {
		const parts = ["1,x\n", "9,q\n"];
		const s = await store(new Uint8Array(32).fill(2), parts, (d) => ({
			kind: "rows", tables: [
				{ name: "One", header: ["a", "b"], parts: [{ part: 0, rows: 1, plaintext_bytes: 4, plaintext_sha256: d[0] }] },
				{ name: "Two", header: ["a", "b"], parts: [{ part: 1, rows: 1, plaintext_bytes: 4, plaintext_sha256: d[1] }] },
			],
		}));
		const r = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, manifest: manifest({ source_format: "xlsx" }), fetchImpl: s.fetchImpl });
		expect(r.filename).toBe("anonymised.xlsx");
		expect(XLSX.read(new Uint8Array(await r.blob!.arrayBuffer()), { type: "array" }).SheetNames).toEqual(["One", "Two"]);
	});
	test("swapped parts fail authentication", async () => {
		const parts = ["1\n", "2\n"];
		const s = await store(new Uint8Array(32).fill(3), parts, rowsSummary(parts), { swap: true });
		await expect(downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, manifest: manifest(), fetchImpl: s.fetchImpl })).rejects.toThrow("authentication");
	});
	test("a wrong digest is refused, always", async () => {
		const parts = ["1\n"];
		const s = await store(new Uint8Array(32).fill(4), parts, () => ({ kind: "rows", tables: [{ name: "t", header: ["a"], parts: [{ part: 0, rows: 1, plaintext_bytes: 2, plaintext_sha256: "0".repeat(64) }] }] }));
		await expect(downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, manifest: manifest(), fetchImpl: s.fetchImpl })).rejects.toThrow("digest");
	});
	test("a summary that skips a part, or belongs to another job, is refused", async () => {
		const parts = ["1\n", "2\n"];
		const s = await store(new Uint8Array(32).fill(5), parts, (d) => ({ kind: "rows", tables: [{ name: "t", header: ["a"], parts: [{ part: 0, rows: 1, plaintext_bytes: 2, plaintext_sha256: d[0] }] }] }));
		await expect(downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, manifest: manifest(), fetchImpl: s.fetchImpl })).rejects.toThrow("every output part");
		const t = await store(new Uint8Array(32).fill(6), ["1\n"], rowsSummary(["1\n"]), { tamperSummary: true });
		await expect(downloadResult({ downloadUrl: SAS, jobId: JOB, keys: t.keys, manifest: manifest(), fetchImpl: t.fetchImpl })).rejects.toThrow("summary");
	});
	test("files: partial failure is surfaced, failed files produce no entry; all failed gives no blob", async () => {
		const parts = ["AA"];
		const s = await store(new Uint8Array(32).fill(7), parts, (d) => ({
			kind: "files", files: [
				{ part: 0, path: "ct/001.dcm", bytes: 2, sha256: d[0], ok: true },
				{ path: "ct/002.dcm", ok: false, error_code: "INVALID_INPUT" },
			],
		}));
		const m = manifest({ kind: "files", tables: undefined, source_format: "dicom" });
		const r = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, manifest: m, fetchImpl: s.fetchImpl });
		expect(r.failures).toEqual([{ path: "ct/002.dcm", error_code: "INVALID_INPUT" }]);
		expect(r.filename).toBe("anonymised.zip");
		const z = await store(new Uint8Array(32).fill(8), [], () => ({ kind: "files", files: [{ path: "a.dcm", ok: false, error_code: "INVALID_INPUT" }] }));
		const none = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys: z.keys, manifest: m, fetchImpl: z.fetchImpl });
		expect(none.blob).toBeNull();
		expect(none.failures.length).toBe(1);
	});
	test("an expired link reports itself", async () => {
		const s = await store(new Uint8Array(32), ["1\n"], rowsSummary(["1\n"]));
		await expect(downloadResult({ downloadUrl: SAS.replace("sig=abc", "sig=bad"), jobId: JOB, keys: s.keys, manifest: manifest(), fetchImpl: s.fetchImpl })).rejects.toThrow("expired");
	});
});

describe("files layout", () => {
	const filesSummary = (paths: string[], bytes: number[]) => (d: string[]) => ({
		kind: "files", files: paths.map((p, i) => ({ path: p, ok: true, part: i, bytes: bytes[i], sha256: d[i] })),
	});
	test("single: one result is the file itself, so the DICOM and image viewers get a .dcm, not an archive", async () => {
		const parts = ["DICMDATA"];
		const s = await store(new Uint8Array(32).fill(3), parts, filesSummary(["scan/IM0001.dcm"], [8]));
		const r = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, fetchImpl: s.fetchImpl, layout: "single" });
		expect(r.filename).toBe("IM0001.dcm");
		expect(await r.blob!.text()).toBe("DICMDATA");
		const zip = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, fetchImpl: s.fetchImpl });
		expect(zip.filename).toBe("anonymised.zip");
	});
	test("json-array: documents split per part come back as one array, in part order", async () => {
		const parts = ['{"a":1}', '{"a":2}', '{"a":3}'];
		const s = await store(new Uint8Array(32).fill(4), parts, filesSummary(["v/doc-00000.json", "v/doc-00001.json", "v/doc-00002.json"], [7, 7, 7]));
		const r = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, fetchImpl: s.fetchImpl, layout: "json-array" });
		expect(r.filename).toBe("anonymised.json");
		expect(JSON.parse(await r.blob!.text())).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
	});
	test("a manifest is optional (flow B): rows still come back", async () => {
		const parts = ["1,x\n"];
		const s = await store(new Uint8Array(32).fill(5), parts, rowsSummary(parts));
		const r = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys: s.keys, fetchImpl: s.fetchImpl });
		expect(await r.blob!.text()).toBe("a,b\n1,x\n");
	});
});

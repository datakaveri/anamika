import { describe, expect, test } from "bun:test";
import { childUrl } from "./blobUpload";
import { countOutputParts, downloadResult } from "./download";
import { aad, deriveBundleKeys, partName, sealObject, sha256Hex } from "../bundle/bundleCrypto";
import { canonicalJson, type BundleManifest } from "../bundle/manifest";
import * as XLSX from "xlsx";

const JOB = "job-abc123";
const SAS = "https://acct.blob.core.windows.net/c/staging/job-abc123/apply/?sv=1&sig=abc";

test("childUrl keeps the SAS query and encodes names", () => {
	expect(childUrl("https://a/c/staging/j/?sig=x", "part-00001.enc")).toBe("https://a/c/staging/j/part-00001.enc?sig=x");
	expect(childUrl("https://a/c/staging/j?sig=x", "a b/c.enc")).toBe("https://a/c/staging/j/a%20b/c.enc?sig=x");
});

async function store(kUser: Uint8Array, parts: string[], opts: { summary?: any; omitSummary?: boolean; swap?: boolean } = {}) {
	const keys = await deriveBundleKeys(kUser);
	const files = new Map<string, Uint8Array>();
	const N = parts.length;
	for (let n = 0; n < N; n++) {
		files.set(`/c/staging/${JOB}/apply/${partName(n)}`, await sealObject(keys.output, aad.output(JOB, n, N), new TextEncoder().encode(parts[n])));
	}
	if (opts.swap) {
		const a = `/c/staging/${JOB}/apply/${partName(0)}`, b = `/c/staging/${JOB}/apply/${partName(1)}`;
		const t = files.get(a)!; files.set(a, files.get(b)!); files.set(b, t);
	}
	if (!opts.omitSummary) {
		files.set(`/c/staging/${JOB}/apply/summary.enc`, await sealObject(keys.summary, aad.applySummary(JOB), new TextEncoder().encode(canonicalJson(opts.summary ?? {}))));
	}
	const fetchImpl = (async (url: string, init?: RequestInit) => {
		const u = new URL(url);
		if (u.searchParams.get("sig") !== "abc") return new Response(null, { status: 403 });
		const b = files.get(u.pathname);
		if (!b) return new Response(null, { status: 404 });
		return init?.method === "HEAD" ? new Response(null, { status: 200 }) : new Response(b as BodyInit, { status: 200 });
	}) as any;
	return { keys, fetchImpl };
}

const manifest = (over: Partial<BundleManifest> = {}): BundleManifest => ({
	bundle_version: 1, job_id: JOB, application: "kanon", kind: "rows", source_format: "csv", part_count: 2, config: {},
	tables: [{ name: "t", header: ["a", "b"], parts: [] }], ...over,
});

describe("download", () => {
	test("counts parts for any N by probing", async () => {
		for (const n of [1, 2, 3, 5, 8, 9, 33]) {
			const { fetchImpl } = await store(new Uint8Array(32), Array.from({ length: n }, () => "x\n"));
			expect(await countOutputParts(fetchImpl, SAS.replace("apply/", ""))).toBe(n);
		}
	});
	test("csv: decrypts, checks digests, joins with the header", async () => {
		const parts = ["1,x\n", "2,y\n", "3,z\n"];
		const summary = { parts: await Promise.all(parts.map(async (p, i) => ({ part: i, plaintext_sha256: await sha256Hex(new TextEncoder().encode(p)) }))) };
		const { keys, fetchImpl } = await store(new Uint8Array(32).fill(1), parts, { summary });
		const r = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys, manifest: manifest(), fetchImpl });
		expect(r.filename).toBe("anonymised.csv");
		expect(await r.blob.text()).toBe("a,b\n1,x\n2,y\n3,z\n");
		expect(r.digestsVerified).toBe(true);
	});
	test("xlsx in -> xlsx out, one sheet per table", async () => {
		const { keys, fetchImpl } = await store(new Uint8Array(32).fill(2), ["1,x\n", "9,q\n"], {
			summary: { tables: [{ name: "One", header: ["a", "b"], parts: [0] }, { name: "Two", header: ["a", "b"], parts: [1] }] },
		});
		const r = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys, manifest: manifest({ source_format: "xlsx" }), fetchImpl });
		expect(r.filename).toBe("anonymised.xlsx");
		const wb = XLSX.read(new Uint8Array(await r.blob.arrayBuffer()), { type: "array" });
		expect(wb.SheetNames).toEqual(["One", "Two"]);
	});
	test("a swapped pair of parts fails authentication", async () => {
		const { keys, fetchImpl } = await store(new Uint8Array(32).fill(3), ["1\n", "2\n"], { swap: true });
		await expect(downloadResult({ downloadUrl: SAS, jobId: JOB, keys, manifest: manifest(), fetchImpl })).rejects.toThrow("authentication");
	});
	test("a wrong digest in the summary is refused", async () => {
		const { keys, fetchImpl } = await store(new Uint8Array(32).fill(4), ["1\n"], { summary: { parts: [{ part: 0, plaintext_sha256: "0".repeat(64) }] } });
		await expect(downloadResult({ downloadUrl: SAS, jobId: JOB, keys, manifest: manifest(), fetchImpl })).rejects.toThrow("digest");
	});
	test("files become a zip; missing summary only warns", async () => {
		const { keys, fetchImpl } = await store(new Uint8Array(32).fill(5), ["AA", "BB"], { omitSummary: true });
		const r = await downloadResult({ downloadUrl: SAS, jobId: JOB, keys, manifest: manifest({ kind: "files", tables: undefined, source_format: "dicom" }), fetchImpl });
		expect(r.filename).toBe("anonymised.zip");
		expect(r.warnings.length).toBeGreaterThan(0);
	});
	test("an expired link reports itself", async () => {
		const { keys, fetchImpl } = await store(new Uint8Array(32), ["1\n"]);
		await expect(downloadResult({ downloadUrl: SAS.replace("sig=abc", "sig=bad"), jobId: JOB, keys, manifest: manifest(), fetchImpl })).rejects.toThrow("expired");
	});
});

/**
 * Fetch apply/ parts with the AO's read-only SAS link, decrypt, verify, join.
 *
 * Pure (fetch injected) so it is testable; downloadWorker.ts runs it off the
 * main thread so output plaintext does not sit on the main-thread heap.
 *
 * Contract gaps this code has to work around (reported to the contract owners):
 *  - N for the AAD "of-N" is not given anywhere the browser can read before
 *    decrypting, so it is found by probing with HEAD (doubling, then bisecting;
 *    parts are contiguous from 00000).
 *  - Where the OUTPUT header, table split and per-part digests live is not
 *    specified. We read them, when present, from apply/summary.enc (k_summary):
 *    { tables?: [{name, header, parts: [n..]}], files?: [{part, path}],
 *      parts?: [{part, rows?, plaintext_sha256}] }. Without it, a single input
 *    table is assumed (header from the input manifest) and digests are not
 *    checked (AEAD with the AAD still authenticates each part and its position).
 */
import { aad, openObject, partName, sha256Hex } from "../bundle/bundleCrypto";
import type { BundleManifest } from "../bundle/manifest";
import { childUrl } from "./blobUpload";
import { serializeRow } from "../prep/csvStream";
import { csvTablesToWorkbook } from "../prep/excel";
import { zipStore } from "@/utils/zipStore";

type F = (input: string, init?: RequestInit) => Promise<Response>;

export interface OutputSummary {
	tables?: { name: string; header?: string[]; parts: number[] }[];
	files?: { part: number; path: string }[];
	parts?: { part: number; rows?: number; plaintext_sha256?: string }[];
}

export interface DownloadResult {
	filename: string;
	blob: Blob;
	partCount: number;
	digestsVerified: boolean;
	warnings: string[];
}

async function exists(f: F, url: string): Promise<boolean> {
	const r = await f(url, { method: "HEAD" });
	if (r.status === 404) return false;
	if (!r.ok) throw new Error(`Could not read the output (HTTP ${r.status}). The download link may have expired.`);
	return true;
}

/** Number of contiguous output parts starting at 00000. */
export async function countOutputParts(f: F, base: string): Promise<number> {
	if (!(await exists(f, childUrl(base, `apply/${partName(0)}`)))) return 0;
	let lo = 1; // lo parts known to exist
	let hi = 2;
	while (await exists(f, childUrl(base, `apply/${partName(hi - 1)}`))) {
		lo = hi;
		hi *= 2;
		if (hi > 100000) throw new Error("Output has too many parts.");
	}
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (await exists(f, childUrl(base, `apply/${partName(mid - 1)}`))) lo = mid;
		else hi = mid;
	}
	return lo;
}

async function getBytes(f: F, url: string): Promise<Uint8Array> {
	const r = await f(url);
	if (!r.ok) throw new Error(`Download failed (HTTP ${r.status}).`);
	return new Uint8Array(await r.arrayBuffer());
}

/**
 * `downloadUrl` is the AO's link (ao.yaml: "to staging/{job}/apply/"). Whether
 * it ends in apply/ or at the job root, both are normalised to the job root so
 * children are always addressed as apply/<name>.
 */
export async function downloadResult(a: {
	downloadUrl: string;
	jobId: string;
	keys: { output: CryptoKey; summary: CryptoKey };
	manifest: BundleManifest;
	fetchImpl?: F;
	onProgress?: (done: number, total: number) => void;
	baseName?: string;
}): Promise<DownloadResult> {
	const f: F = a.fetchImpl ?? ((i, n) => fetch(i, n));
	// Normalise to the job-root form used by countOutputParts ("apply/..." children).
	const base = /\/apply\/?(\?|$)/.test(a.downloadUrl) ? a.downloadUrl.replace(/apply\/?(?=\?|$)/, "") : a.downloadUrl;
	const warnings: string[] = [];

	const N = await countOutputParts(f, base);
	if (N === 0) throw new Error("The job has no output parts.");

	let summary: OutputSummary | null = null;
	const sUrl = childUrl(base, "apply/summary.enc");
	if (await exists(f, sUrl)) {
		try {
			summary = JSON.parse(new TextDecoder().decode(await openObject(a.keys.summary, aad.applySummary(a.jobId), await getBytes(f, sUrl))));
		} catch (e) {
			throw new Error(`The output summary failed verification: ${e instanceof Error ? e.message : e}`);
		}
	} else warnings.push("No output summary found; row counts and digests were not checked.");

	const digests = new Map<number, string>();
	for (const p of summary?.parts ?? []) if (p.plaintext_sha256) digests.set(p.part, p.plaintext_sha256);

	const plain: Uint8Array[] = [];
	for (let n = 0; n < N; n++) {
		const obj = await getBytes(f, childUrl(base, `apply/${partName(n)}`));
		const pt = await openObject(a.keys.output, aad.output(a.jobId, n, N), obj);
		const want = digests.get(n);
		if (want && (await sha256Hex(pt)) !== want) throw new Error(`Output part ${n} does not match its recorded digest.`);
		plain.push(pt);
		a.onProgress?.(n + 1, N);
	}
	const digestsVerified = digests.size === N;
	if (!digestsVerified) warnings.push("Not every output part had a recorded digest.");

	const stem = a.baseName ?? "anonymised";
	const m = a.manifest;
	if (m.kind === "files") {
		const paths = new Map((summary?.files ?? []).map((x) => [x.part, x.path]));
		if (N === 1 && !summary?.files) return { filename: `${stem}.bin`, blob: new Blob([plain[0] as BlobPart]), partCount: N, digestsVerified, warnings };
		const entries = plain.map((data, n) => ({ name: paths.get(n) ?? `output/${partName(n).replace(".enc", "")}`, data }));
		return { filename: `${stem}.zip`, blob: zipStore(entries), partCount: N, digestsVerified, warnings };
	}

	// rows: group parts into tables, prefix each with its header.
	const inTables = m.tables ?? [];
	const groups = summary?.tables ?? (inTables.length === 1
		? [{ name: inTables[0].name, header: inTables[0].header, parts: plain.map((_, i) => i) }]
		: null);
	if (!groups) throw new Error("The output summary does not say which parts belong to which table.");
	const tables = groups.map((g) => {
		const header = g.header ?? inTables.find((t) => t.name === g.name)?.header;
		if (!header) throw new Error(`No header known for table "${g.name}".`);
		return { name: g.name, csv: new Blob([serializeRow(header), ...g.parts.map((p) => plain[p] as BlobPart)], { type: "text/csv" }) };
	});
	if (m.source_format === "xlsx") {
		const xlsx = await csvTablesToWorkbook(tables);
		return { filename: `${stem}.xlsx`, blob: new Blob([xlsx as BlobPart]), partCount: N, digestsVerified, warnings };
	}
	if (tables.length === 1) return { filename: `${stem}.csv`, blob: tables[0].csv, partCount: N, digestsVerified, warnings };
	const entries = await Promise.all(tables.map(async (t) => ({ name: `${t.name}.csv`, data: new Uint8Array(await t.csv.arrayBuffer()) })));
	return { filename: `${stem}.zip`, blob: zipStore(entries), partCount: N, digestsVerified, warnings };
}

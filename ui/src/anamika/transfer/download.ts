/**
 * Fetch apply/ parts with the AO's read-only SAS link, decrypt, verify, join.
 *
 * Pure (fetch injected) so it is testable; downloadWorker.ts runs it off the
 * main thread so output plaintext does not sit on the main-thread heap.
 *
 * Order matters: apply/summary.enc is read and verified FIRST. It is the only
 * place the output part count N (the "of-N" in every output AAD) lives, and it
 * carries each part's digest, so no part is decrypted without knowing N and
 * every decrypted part is checked against its recorded digest.
 */
import { aad, openObject, partName, sha256Hex } from "../bundle/bundleCrypto";
import { parseSummary, type BundleSummary } from "../bundle/bundleSummary";
import type { BundleManifest } from "../bundle/manifest";
import { childUrl } from "./blobUpload";
import { serializeRow } from "../prep/csvStream";
import { csvTablesToWorkbook } from "../prep/excel";
import { zipStore } from "@/utils/zipStore";

type F = (input: string, init?: RequestInit) => Promise<Response>;

export interface FileFailure { path: string; error_code: string }
export interface DownloadResult {
	filename: string;
	/** Null when the run produced no output (every file failed, or zero parts). */
	blob: Blob | null;
	partCount: number;
	/** Per-input-file failures (files runs). Non-empty means PARTIAL_FAILURE or ALL_FAILED. */
	failures: FileFailure[];
	stats: { k?: number; rows_in?: number; rows_out?: number; suppressed?: number; suppression_rate?: number };
	extra?: Record<string, unknown>;
}

async function getBytes(f: F, url: string, what: string): Promise<Uint8Array> {
	const r = await f(url);
	if (r.status === 403) throw new Error("The download link was refused (HTTP 403); it may have expired. Request a new one.");
	if (!r.ok) throw new Error(`Could not read ${what} (HTTP ${r.status}).`);
	return new Uint8Array(await r.arrayBuffer());
}

/**
 * How a files result is handed back.
 *   zip        every file under its path (a folder run, and the default)
 *   single     one input file gives that file itself, so the single-file DICOM and
 *              image viewers get the .dcm / image rather than an archive
 *   json-array JSON documents (a nested-JSON run split into one part per document)
 *              come back as one JSON array, the shape the input had
 */
export type FilesLayout = "zip" | "single" | "json-array";

const baseName = (p: string) => p.replace(/^.*\//, "");
const MEDIA: Record<string, string> = { json: "application/json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", dcm: "application/dicom", csv: "text/csv" };
const mediaOf = (p: string) => MEDIA[(p.split(".").pop() ?? "").toLowerCase()] ?? "application/octet-stream";

export async function downloadResult(a: {
	/** The AO's download_url: a read-only directory SAS on apply/. */
	downloadUrl: string;
	jobId: string;
	keys: { output: CryptoKey; summary: CryptoKey };
	/** Only its source_format is read. Absent in flow B, where the manifest never visits the browser. */
	manifest?: Pick<BundleManifest, "source_format">;
	fetchImpl?: F;
	onProgress?: (done: number, total: number) => void;
	baseName?: string;
	layout?: FilesLayout;
}): Promise<DownloadResult> {
	const f: F = a.fetchImpl ?? ((i, n) => fetch(i, n));
	const sealed = await getBytes(f, childUrl(a.downloadUrl, "summary.enc"), "the output summary");
	let summary: BundleSummary;
	try {
		summary = parseSummary(new TextDecoder().decode(await openObject(a.keys.summary, aad.applySummary(a.jobId), sealed)), a.jobId);
	} catch (e) {
		throw new Error(e instanceof Error && e.message.startsWith("The output summary") ? e.message : `The output summary failed verification: ${e instanceof Error ? e.message : e}`);
	}
	const N = summary.part_count;
	const stats = { k: summary.k, rows_in: summary.rows_in, rows_out: summary.rows_out, suppressed: summary.suppressed, suppression_rate: summary.suppression_rate };
	const failures = (summary.files ?? []).filter((x) => !x.ok).map((x) => ({ path: x.path, error_code: x.error_code! }));
	const base = { partCount: N, failures, stats, extra: summary.extra };
	const stem = a.baseName ?? "anonymised";

	// What the summary promises for each part: digest (and size) to check.
	const expect = new Map<number, { sha: string; bytes: number }>();
	const claim = (part: number, sha: string, bytes: number) => {
		if (!(part >= 0 && part < N) || expect.has(part)) throw new Error(`The output summary lists part ${part} twice or out of range.`);
		expect.set(part, { sha, bytes });
	};
	for (const t of summary.tables ?? []) for (const p of t.parts) claim(p.part, p.plaintext_sha256, p.plaintext_bytes);
	for (const x of summary.files ?? []) if (x.ok) claim(x.part!, x.sha256!, x.bytes!);
	if (expect.size !== N) throw new Error("The output summary does not account for every output part.");
	if (N === 0) return { ...base, filename: stem, blob: null };

	const plain: Uint8Array[] = [];
	for (let n = 0; n < N; n++) {
		const obj = await getBytes(f, childUrl(a.downloadUrl, partName(n)), `output part ${n}`);
		const pt = await openObject(a.keys.output, aad.output(a.jobId, n, N), obj);
		const want = expect.get(n)!;
		if (pt.length !== want.bytes || (await sha256Hex(pt)) !== want.sha) {
			throw new Error(`Output part ${n} does not match its recorded digest.`);
		}
		plain.push(pt);
		a.onProgress?.(n + 1, N);
	}

	if (summary.kind === "files") {
		const entries = summary.files!.filter((x) => x.ok).map((x) => ({ name: x.path, data: plain[x.part!] }));
		const layout = a.layout ?? "zip";
		if (layout !== "zip" && entries.length === 1) {
			const e = entries[0];
			return { ...base, filename: baseName(e.name), blob: new Blob([e.data as BlobPart], { type: mediaOf(e.name) }) };
		}
		if (layout === "json-array" && entries.length > 1 && entries.every((e) => /\.json$/i.test(e.name))) {
			const dec = new TextDecoder();
			const docs = entries.map((e) => dec.decode(e.data));
			// The parts are already JSON text: join them rather than parse and re-serialise every document.
			return { ...base, filename: `${stem}.json`, blob: new Blob([`[${docs.join(",")}]`], { type: "application/json" }) };
		}
		return { ...base, filename: `${stem}.zip`, blob: zipStore(entries) };
	}

	const tables = summary.tables!.map((t) => ({
		name: t.name,
		csv: new Blob([serializeRow(t.header), ...t.parts.map((p) => plain[p.part] as BlobPart)], { type: "text/csv" }),
	}));
	if (a.manifest?.source_format === "xlsx") {
		return { ...base, filename: `${stem}.xlsx`, blob: new Blob([(await csvTablesToWorkbook(tables)) as BlobPart]) };
	}
	if (tables.length === 1) return { ...base, filename: `${stem}.csv`, blob: tables[0].csv };
	const entries = await Promise.all(tables.map(async (t) => ({ name: `${t.name}.csv`, data: new Uint8Array(await t.csv.arrayBuffer()) })));
	return { ...base, filename: `${stem}.zip`, blob: zipStore(entries) };
}

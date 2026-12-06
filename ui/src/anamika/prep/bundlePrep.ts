/**
 * Data preparation for flow A: split, hash, describe, then seal one part at a time.
 *
 * Two passes over the input, on purpose. The job id (needed in every AAD) only
 * exists after POST /jobs, and POST /jobs needs the part count and byte size. So:
 *   planBundle   - no key, no job id: split, count, hash each plaintext part.
 *   sealBundle   - after the job exists: split again (deterministic), check each
 *                  part still hashes to the plan, seal it, hand it to a sink
 *                  (the Blob uploader), drop it.
 * Memory is one part (plus its ciphertext) at any time, never the dataset.
 */

import { aad, b64decode, partName, sealObject, sha256Hex, type BundleKeys } from "../bundle/bundleCrypto";
import {
	canonicalJson, type ApplicationId, type BundleManifest, type FileEntry, type ManifestKey,
	type ManifestVault, type RowPartEntry, type SourceFormat, type TableEntry,
} from "../bundle/manifest";
import { limitsFor, scanTable, splitTable, type TableScan } from "./csvStream";

export type PrepInput =
	| { kind: "rows"; sourceFormat: SourceFormat; tables: { name: string; blob: Blob }[] }
	| { kind: "files"; sourceFormat: SourceFormat; files: { path: string; blob: Blob; mediaType?: string }[] };

export interface PrepPlan {
	kind: "rows" | "files";
	sourceFormat: SourceFormat;
	partCount: number;
	/** Plaintext bytes across all parts (sizing hint for the AO). */
	byteSize: number;
	rowCount?: number;
	tables?: (TableEntry & { scan: TableScan })[];
	files?: FileEntry[];
}

/** Largest single file accepted as one part: matches the existing folder-upload caps (1 GiB). */
export const MAX_FILE_PART_BYTES = 1024 * 1024 * 1024;

export function normaliseRelativePath(p: string): string {
	const q = p.replace(/\\/g, "/").replace(/^\.\//, "");
	if (!q || q.startsWith("/") || q.split("/").some((s) => s === "..")) {
		throw new Error(`Unsafe path in folder: ${p}`);
	}
	return q;
}

async function* plainParts(
	input: PrepInput,
	scans?: TableScan[]
): AsyncGenerator<{ part: number; bytes: Uint8Array; rows?: number; tableIndex?: number; fileIndex?: number }> {
	let part = 0;
	if (input.kind === "rows") {
		for (let t = 0; t < input.tables.length; t++) {
			const blob = input.tables[t].blob;
			const scan = scans?.[t] ?? (await scanTable(blob));
			for await (const p of splitTable(blob, scan, limitsFor(scan))) {
				yield { part: part++, bytes: p.bytes, rows: p.rows, tableIndex: t };
			}
		}
	} else {
		for (let f = 0; f < input.files.length; f++) {
			const file = input.files[f];
			if (file.blob.size > MAX_FILE_PART_BYTES) {
				throw new Error(`${file.path} is larger than 1 GiB; one file is one part and must fit in browser memory.`);
			}
			yield { part: part++, bytes: new Uint8Array(await file.blob.arrayBuffer()), fileIndex: f };
		}
	}
}

export async function planBundle(
	input: PrepInput,
	onProgress?: (done: number) => void
): Promise<PrepPlan> {
	let byteSize = 0;
	let count = 0;
	if (input.kind === "rows") {
		if (!input.tables.length) throw new Error("No table to prepare.");
		const names = new Set<string>();
		for (const t of input.tables) {
			if (names.has(t.name)) throw new Error(`Two tables are called "${t.name}".`);
			names.add(t.name);
		}
		const scans: TableScan[] = [];
		for (const t of input.tables) scans.push(await scanTable(t.blob));
		const tables: (TableEntry & { scan: TableScan })[] = input.tables.map((t, i) => ({
			name: t.name, header: scans[i].header, parts: [] as RowPartEntry[], scan: scans[i],
		}));
		for await (const p of plainParts(input, scans)) {
			tables[p.tableIndex!].parts.push({
				part: p.part, rows: p.rows!, plaintext_bytes: p.bytes.length, plaintext_sha256: await sha256Hex(p.bytes),
			});
			byteSize += p.bytes.length;
			count++;
			onProgress?.(count);
		}
		return {
			kind: "rows", sourceFormat: input.sourceFormat, partCount: count, byteSize,
			rowCount: scans.reduce((a, s) => a + s.rows, 0), tables,
		};
	}
	if (!input.files.length) throw new Error("The folder has no files.");
	const files: FileEntry[] = [];
	for await (const p of plainParts(input)) {
		const f = input.files[p.fileIndex!];
		const entry: FileEntry = {
			part: p.part, path: normaliseRelativePath(f.path),
			plaintext_bytes: p.bytes.length, plaintext_sha256: await sha256Hex(p.bytes),
		};
		if (f.mediaType) entry.media_type = f.mediaType;
		files.push(entry);
		byteSize += p.bytes.length;
		count++;
			onProgress?.(count);
	}
	return { kind: "files", sourceFormat: input.sourceFormat, partCount: count, byteSize: Math.max(1, byteSize), files };
}

export interface ManifestOptions {
	jobId: string;
	application: ApplicationId;
	config: Record<string, unknown>;
	keys?: ManifestKey[];
	vaults?: ManifestVault[];
	needsNer?: boolean;
	createdBy?: string;
}

export function buildManifest(plan: PrepPlan, o: ManifestOptions): BundleManifest {
	const m: BundleManifest = {
		bundle_version: 1,
		job_id: o.jobId,
		application: o.application,
		kind: plan.kind,
		source_format: plan.sourceFormat,
		part_count: plan.partCount,
		config: o.config,
		keys: o.keys ?? [],
		vaults: o.vaults ?? [],
		ner: { required: !!o.needsNer },
		created_by: o.createdBy ?? "spider-ui/anamika-v1",
	};
	if (plan.kind === "rows") {
		// `scan` is planning state, not part of the manifest.
		m.tables = plan.tables!.map(({ name, header, parts }) => ({ name, header, parts }));
	} else m.files = plan.files;
	return m;
}

export interface SealedObject { name: string; object: Uint8Array; sha256: string }

/**
 * Picking up an interrupted upload. `committed` objects are already whole in
 * Blob: they are not sealed or sent again. `nonceFor` returns the nonce recorded
 * for a half-sent object so it re-seals to the very same bytes (same key, same
 * AAD, same plaintext: the digest check against the plan below guarantees the
 * plaintext), which keeps its already-uploaded blocks valid. It must return
 * undefined for an object never started, which then gets a fresh random nonce.
 */
export interface SealResume {
	committed: ReadonlyMap<string, UploadedObject>;
	nonceFor: (name: string) => Uint8Array | undefined;
}
export type ObjectSink = (o: SealedObject) => Promise<void>;
export interface UploadedObject { name: string; bytes: number; sha256: string }

/**
 * Seal every part and the manifest, handing each to `sink` in turn. Returns the
 * (name, size, ciphertext digest) list for POST /uploaded.
 *
 * `testNonces` is for the unit test only (see sealObject).
 */
export async function sealBundle(
	input: PrepInput,
	plan: PrepPlan,
	manifest: BundleManifest,
	keys: Pick<BundleKeys, "input" | "manifest">,
	sink: ObjectSink,
	onProgress?: (done: number, total: number) => void,
	testNonces?: (name: string) => Uint8Array | undefined,
	resume?: SealResume
): Promise<UploadedObject[]> {
	const planned = new Map<number, string>();
	for (const t of plan.tables ?? []) for (const p of t.parts) planned.set(p.part, p.plaintext_sha256);
	for (const f of plan.files ?? []) planned.set(f.part, f.plaintext_sha256);
	const uploaded: UploadedObject[] = [];
	const nonce = (name: string) => testNonces?.(name) ?? resume?.nonceFor(name);
	const emit = async (name: string, object: Uint8Array) => {
		const sha256 = await sha256Hex(object);
		await sink({ name, object, sha256 });
		uploaded.push({ name, bytes: object.length, sha256 });
	};
	let done = 0;
	const scans = plan.tables?.map((t) => t.scan);
	for await (const p of plainParts(input, scans)) {
		if ((await sha256Hex(p.bytes)) !== planned.get(p.part)) {
			// The file changed between planning and sealing; the manifest digest would lie.
			throw new Error("The input changed while it was being prepared. Select it again and retry.");
		}
		const name = partName(p.part);
		const already = resume?.committed.get(name);
		if (already) {
			p.bytes.fill(0);
			uploaded.push(already);
			done++;
			onProgress?.(done, plan.partCount);
			continue;
		}
		const obj = await sealObject(keys.input, aad.input(manifest.job_id, p.part, plan.partCount), p.bytes, nonce(name));
		p.bytes.fill(0);
		await emit(name, obj);
		done++;
		onProgress?.(done, plan.partCount);
	}
	if (done !== plan.partCount) throw new Error("Part count changed while sealing.");
	const alreadyM = resume?.committed.get("manifest.enc");
	if (alreadyM) uploaded.push(alreadyM);
	else {
		const mobj = await sealObject(
			keys.manifest, aad.manifest(manifest.job_id),
			new TextEncoder().encode(canonicalJson(manifest)), nonce("manifest.enc")
		);
		await emit("manifest.enc", mobj);
	}
	return uploaded;
}

export { b64decode };

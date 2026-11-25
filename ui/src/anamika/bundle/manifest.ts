/**
 * The plaintext of manifest.enc (contracts/schemas/bundle-manifest.schema.json).
 *
 * Everything an operator might want to alter lives in here, encrypted, rather
 * than in the job request the AO can read.
 */

export type ApplicationId =
	| "kanon" | "dp" | "skald_dicom" | "skald_image" | "fhir_bundle" | "nested_json" | "ocr" | "detokenize";
export type KeyKind = "hmac_salt" | "aes_key" | "fpe_key" | "vault_key";
export type SourceFormat = "csv" | "xlsx" | "json" | "ndjson" | "dicom" | "image" | "pdf" | "docx" | "other";

export interface RowPartEntry { part: number; rows: number; plaintext_bytes: number; plaintext_sha256: string }
export interface FileEntry { part: number; path: string; media_type?: string; plaintext_bytes: number; plaintext_sha256: string }
export interface TableEntry { name: string; header: string[]; parts: RowPartEntry[] }
export interface ManifestKey { slot: string; table?: string; column: string; kind: KeyKind }
export interface ManifestVault { slot: string; vault_id: string; base_version?: number; column: string; table?: string; mode: "read" | "write" }

export interface BundleManifest {
	bundle_version: 1;
	job_id: string;
	application: ApplicationId;
	kind: "rows" | "files";
	source_format: SourceFormat;
	part_count: number;
	tables?: TableEntry[];
	files?: FileEntry[];
	config: Record<string, unknown>;
	keys?: ManifestKey[];
	vaults?: ManifestVault[];
	ner?: { required: boolean };
	created_by?: string;
}

/**
 * Deterministic JSON: keys sorted at every level, no whitespace. The contract's
 * vectors are in this form, and a stable form means the manifest bytes depend
 * only on content (useful when comparing across implementations).
 */
export function canonicalJson(v: unknown): string {
	if (v === null || typeof v !== "object") return JSON.stringify(v);
	if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
	const o = v as Record<string, unknown>;
	return `{${Object.keys(o)
		.filter((k) => o[k] !== undefined)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
		.join(",")}}`;
}

const SHA = /^[0-9a-f]{64}$/;
const APPS = ["kanon", "dp", "skald_dicom", "skald_image", "fhir_bundle", "nested_json", "ocr", "detokenize"];
const FORMATS = ["csv", "xlsx", "json", "ndjson", "dicom", "image", "pdf", "docx", "other"];
const TOP = ["bundle_version", "job_id", "application", "kind", "source_format", "part_count", "tables", "files", "config", "keys", "vaults", "ner", "created_by"];

/**
 * A hand-written check of the schema's rules (no JSON-schema library in the
 * dependency set). Returns a list of problems; empty means valid. The test
 * runs it over the contract's valid and invalid examples when they exist.
 */
export function validateManifest(m: any): string[] {
	const e: string[] = [];
	if (!m || typeof m !== "object" || Array.isArray(m)) return ["manifest must be an object"];
	for (const k of Object.keys(m)) if (!TOP.includes(k)) e.push(`unknown field ${k}`);
	for (const k of ["bundle_version", "job_id", "application", "kind", "source_format", "part_count", "config"]) {
		if (m[k] === undefined) e.push(`missing ${k}`);
	}
	if (m.bundle_version !== 1) e.push("bundle_version must be 1");
	if (typeof m.job_id !== "string" || !/^[a-z0-9-]{6,64}$/.test(m.job_id)) e.push("bad job_id");
	if (!APPS.includes(m.application)) e.push("bad application");
	if (!FORMATS.includes(m.source_format)) e.push("bad source_format");
	if (!Number.isInteger(m.part_count) || m.part_count < 1 || m.part_count > 99999) e.push("bad part_count");
	if (!m.config || typeof m.config !== "object" || Array.isArray(m.config)) e.push("config must be an object");
	if (m.kind === "rows") {
		if (!Array.isArray(m.tables) || !m.tables.length) e.push("rows needs tables");
		if (m.files !== undefined) e.push("rows must not have files");
		for (const t of m.tables ?? []) {
			if (!t.name || !Array.isArray(t.header) || !t.header.length) e.push("bad table");
			if (!Array.isArray(t.parts) || !t.parts.length) e.push("table needs parts");
			for (const p of t.parts ?? []) {
				if (!(p.part >= 0 && p.rows >= 0 && p.plaintext_bytes >= 0) || !SHA.test(p.plaintext_sha256 ?? "")) e.push("bad row part");
				for (const k of Object.keys(p)) if (!["part", "rows", "plaintext_bytes", "plaintext_sha256"].includes(k)) e.push(`unknown part field ${k}`);
			}
		}
	} else if (m.kind === "files") {
		if (!Array.isArray(m.files) || !m.files.length) e.push("files needs files");
		if (m.tables !== undefined) e.push("files must not have tables");
		for (const f of m.files ?? []) {
			if (typeof f.path !== "string" || !/^(?!\/)(?!.*(^|\/)\.\.(\/|$)).+$/.test(f.path)) e.push(`bad path ${f.path}`);
			if (!(f.part >= 0) || !(f.plaintext_bytes >= 0) || !SHA.test(f.plaintext_sha256 ?? "")) e.push("bad file entry");
		}
	} else e.push("bad kind");
	for (const k of m.keys ?? []) if (!/^key-[0-9]{2}$/.test(k.slot) || !k.column) e.push("bad key entry");
	for (const v of m.vaults ?? []) if (!/^key-[0-9]{2}$/.test(v.slot) || !v.vault_id || !["read", "write"].includes(v.mode)) e.push("bad vault entry");
	return e;
}

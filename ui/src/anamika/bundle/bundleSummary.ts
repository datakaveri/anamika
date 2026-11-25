/**
 * apply/summary.enc (contracts/schemas/bundle-summary.schema.json): the ONLY
 * place the output's part count lives. A reader opens and validates it before
 * decrypting any output part.
 */
export interface OutPart { part: number; rows: number; plaintext_bytes: number; plaintext_sha256: string }
export interface SummaryFile {
	part?: number; path: string; media_type?: string; bytes?: number; sha256?: string; ok: boolean; error_code?: string;
}
export interface BundleSummary {
	summary_version: 1; job_id: string; kind: "rows" | "files"; part_count: number;
	k?: number; rows_in?: number; rows_out?: number; suppressed?: number; suppression_rate?: number;
	tables?: { name: string; header: string[]; parts: OutPart[] }[];
	files?: SummaryFile[];
	extra?: Record<string, unknown>;
}

const SHA = /^[0-9a-f]{64}$/;
const TOP = ["summary_version", "job_id", "kind", "part_count", "k", "rows_in", "rows_out", "suppressed", "suppression_rate", "tables", "files", "extra"];
const isInt = (v: unknown, min = 0) => Number.isInteger(v) && (v as number) >= min;

/** Problems with a summary per the schema; empty means valid. */
export function validateSummary(m: any): string[] {
	const e: string[] = [];
	if (!m || typeof m !== "object" || Array.isArray(m)) return ["summary must be an object"];
	for (const k of Object.keys(m)) if (!TOP.includes(k)) e.push(`unknown field ${k}`);
	if (m.summary_version !== 1) e.push("summary_version must be 1");
	if (typeof m.job_id !== "string" || !/^[a-z0-9-]{6,64}$/.test(m.job_id)) e.push("bad job_id");
	if (!isInt(m.part_count) || m.part_count > 99999) e.push("bad part_count");
	if (m.k !== undefined && !isInt(m.k, 1)) e.push("bad k");
	for (const f of ["rows_in", "rows_out", "suppressed"]) if (m[f] !== undefined && !isInt(m[f])) e.push(`bad ${f}`);
	if (m.suppression_rate !== undefined && !(m.suppression_rate >= 0 && m.suppression_rate <= 1)) e.push("bad suppression_rate");
	if (m.kind === "rows") {
		if (!Array.isArray(m.tables)) e.push("rows needs tables");
		if (m.files !== undefined) e.push("rows must not have files");
		for (const t of m.tables ?? []) {
			if (typeof t.name !== "string" || !Array.isArray(t.header) || !Array.isArray(t.parts)) e.push("bad table");
			for (const p of t.parts ?? []) {
				if (!isInt(p.part) || !isInt(p.rows) || !isInt(p.plaintext_bytes) || !SHA.test(p.plaintext_sha256 ?? "")) e.push("bad output part");
				for (const k of Object.keys(p)) if (!["part", "rows", "plaintext_bytes", "plaintext_sha256"].includes(k)) e.push(`unknown part field ${k}`);
			}
		}
	} else if (m.kind === "files") {
		if (!Array.isArray(m.files)) e.push("files needs files");
		if (m.tables !== undefined) e.push("files must not have tables");
		for (const f of m.files ?? []) {
			if (typeof f.path !== "string" || !f.path || typeof f.ok !== "boolean") e.push("bad file entry");
			else if (f.ok) {
				if (!isInt(f.part) || !isInt(f.bytes) || !SHA.test(f.sha256 ?? "")) e.push(`ok file ${f.path} needs part, bytes, sha256`);
			} else if (!/^[A-Z][A-Z0-9_]{0,39}$/.test(f.error_code ?? "")) e.push(`failed file ${f.path} needs error_code`);
		}
	} else e.push("bad kind");
	return e;
}

export function parseSummary(json: string, jobId: string): BundleSummary {
	let m: any;
	try { m = JSON.parse(json); } catch { throw new Error("The output summary is not valid JSON."); }
	const errs = validateSummary(m);
	if (errs.length) throw new Error(`The output summary is invalid: ${errs.slice(0, 3).join("; ")}.`);
	if (m.job_id !== jobId) throw new Error("The output summary belongs to another job.");
	return m as BundleSummary;
}

/** Readable text for the contract's outcome codes (status.json, summary error_code, Job.error_code). */
const MESSAGES: Record<string, string> = {
	INVALID_INPUT: "The data or its configuration failed validation.",
	PARTIAL_FAILURE: "Some files could not be processed. The others were; see the list for which failed.",
	ALL_FAILED: "None of the files could be processed.",
	KEY_UNAVAILABLE: "The secure environment could not obtain a key for this job. Try again; if it persists, contact support.",
	MANIFEST_INVALID: "The job's manifest could not be read or does not match this job.",
	PARTS_MISMATCH: "The uploaded parts do not match the manifest (missing, extra, or changed). Upload again.",
	JOB_FAILED: "The job failed.",
};
export const describeOutcome = (code?: string | null): string =>
	MESSAGES[code ?? ""] ?? (code ? `${MESSAGES.JOB_FAILED} (${code})` : MESSAGES.JOB_FAILED);

import { previewJsonHead } from "@/utils/headPreview";

/**
 * Whether a JSON dataset needs the nested config flow rather than the column one.
 *
 * One object or array value anywhere in the sampled records is enough. The column
 * flow would send it to the agent as the literal text "[object Object]" and
 * configure the whole subtree as a single opaque column — so a dataset that is
 * nested anywhere is nested.
 */
export function hasNestedValues(rows: readonly unknown[] | null | undefined): boolean {
	if (!Array.isArray(rows)) return false;
	return rows.some(
		(row) =>
			row !== null &&
			typeof row === "object" &&
			Object.values(row as Record<string, unknown>).some(
				(v) => v !== null && typeof v === "object"
			)
	);
}

export class NestedSampleError extends Error {}

export interface NestedSample {
	file: File;
	/** True when only the first records were sent, not the whole file. */
	sampled: boolean;
	/** Records in the sample, when it was cut; unknown for a whole file. */
	records: number | null;
}

/** The service refuses anything not named .json, whatever its content. */
function jsonName(name: string): string {
	return /\.json$/i.test(name) ? name : `${name.replace(/\.[^.]*$/, "")}.json`;
}

/**
 * What to send for a nested suggestion.
 *
 * A file that fits is sent whole: the inventory's distinct counts and examples
 * are then exact, and its paths are by construction the paths the enclave will
 * see. A larger one is cut to its first records — but only when the top level is
 * an array. Cutting `{"meta": …, "items": [ … ]}` down to its items would make
 * the sample's paths `[].x` where the real file's are `items[].x`, and the config
 * written for the sample would then match nothing in the data it runs on.
 */
export async function buildNestedSample(
	file: File,
	sampleBytes: number,
	sampleRecords: number
): Promise<NestedSample> {
	const name = jsonName(file.name);
	if (file.size <= sampleBytes) {
		const whole = name === file.name ? file : new File([file], name, { type: "application/json" });
		return { file: whole, sampled: false, records: null };
	}

	const head = await file.slice(0, 1024).text();
	if (head.trimStart()[0] !== "[") {
		const mb = Math.round(sampleBytes / (1024 * 1024));
		throw new NestedSampleError(
			`This file is larger than ${mb} MB and its top level is an object, so a sample of ` +
				"its records cannot be cut without changing its structure. Upload a smaller file " +
				"with the same structure to get a suggestion."
		);
	}

	const { rows } = await previewJsonHead(file, sampleBytes, sampleRecords);
	const json = JSON.stringify(rows);
	return {
		file: new File([json], name, { type: "application/json" }),
		sampled: true,
		records: rows.length,
	};
}

// ── Paths ────────────────────────────────────────────────────────────────────
//
// The same path syntax the LLM service and SKALD use: an object key adds `.key`,
// a list adds `[]`, so a complaint's document URL is
// `[].citizen_documents_details[].document`. Mirrors `_walk`/`format_path` in the
// service's nested_paths.py, so a path listed here is exactly the path a
// suggestion — and the enclave — will use.

function walkPaths(value: unknown, path: string, out: Set<string>): void {
	if (Array.isArray(value)) {
		for (const child of value) walkPaths(child, `${path}[]`, out);
	} else if (value !== null && typeof value === "object") {
		for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
			walkPaths(child, path ? `${path}.${key}` : key, out);
		}
	} else {
		// A null is still a field: `current_assignee_details` is null on every
		// sampled record, but the key is there and can carry a value later.
		out.add(path);
	}
}

/** Every leaf path in a parsed document, in first-seen order. Empty containers have none. */
export function leafPaths(doc: unknown): string[] {
	const out = new Set<string>();
	walkPaths(doc, "", out);
	return Array.from(out).filter(Boolean);
}

/**
 * The values at `column` across preview records, for sample-driven UI such as
 * the masking character picker.
 *
 * A plain key (a CSV column, or a top-level JSON key) is read directly. A path
 * is walked, with the leading `[]` standing for the records themselves, since
 * preview rows are the items of the file's top-level array.
 */
export function valuesAtPath(rows: readonly Record<string, unknown>[], column: string): unknown[] {
	if (rows.some((row) => row && Object.prototype.hasOwnProperty.call(row, column))) {
		return rows.map((row) => row?.[column]);
	}
	const segments = column.replace(/\[\]/g, ".[].").split(".").filter(Boolean);
	if (segments[0] === "[]") segments.shift();
	let current: unknown[] = [...rows];
	for (const seg of segments) {
		const next: unknown[] = [];
		for (const v of current) {
			if (seg === "[]") {
				if (Array.isArray(v)) next.push(...v);
			} else if (v !== null && typeof v === "object" && !Array.isArray(v)) {
				next.push((v as Record<string, unknown>)[seg]);
			}
		}
		current = next;
	}
	return current;
}

// ── Form ⇄ config ────────────────────────────────────────────────────────────

/**
 * Techniques a nested config can use, as `operations` entries: the tabular
 * panels unchanged, addressed by path.
 *
 * There is deliberately no "keep": as on the CSV page, a field with no technique
 * is released unchanged. SKALD's nested mode is the other way round (it removes
 * what nothing names), so buildNestedSkaldConfig writes those fields into its
 * `keep` list explicitly.
 */
export const NESTED_TECHNIQUES = [
	"suppress",
	"hashing_with_salt",
	"masking",
	"tokenization",
	"charcloak",
	"encrypt",
] as const;
export type NestedTechnique = (typeof NESTED_TECHNIQUES)[number];

/** Where the enclave stages the decrypted input, relative to SKALD's root. */
const NESTED_INPUT_PATH = "data";

type Slice = Record<string, unknown>;

const listOf = (v: unknown): string[] =>
	Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : [];

/** Which technique the form currently gives each path. Unlisted paths are absent. */
export function currentNestedActions(slice: Slice | undefined, operations: string[]): Record<string, NestedTechnique> {
	const out: Record<string, NestedTechnique> = {};
	for (const technique of NESTED_TECHNIQUES) {
		if (!operations.includes(technique)) continue;
		for (const path of listOf(slice?.[technique])) out[path] ??= technique;
	}
	return out;
}

/**
 * A suggestion row's action, as the form technique that would hold it. "keep" is
 * absent on purpose: a kept field carries no technique, exactly like an
 * insensitive CSV column.
 */
const ACTION_TO_TECHNIQUE: Record<string, NestedTechnique> = {
	suppress: "suppress",
	hashing_with_salt: "hashing_with_salt",
	masking: "masking",
	tokenization: "tokenization",
	charcloak: "charcloak",
	encrypt: "encrypt",
	// Date coarsening and age banding are not part of the application. Until
	// the suggestion service stops proposing them, such a field lands in
	// Suppression, the protective choice; the user can move it to Masking.
	qi_constraints: "suppress",
	size: "suppress",
};

export interface NestedFormSeed {
	operations: NestedTechnique[];
	/** Field values under `values[data_type]`, keyed as the panels expect. */
	slice: Slice;
}

/**
 * The suggestion, as form values the technique panels can edit.
 *
 * Built from `review`, not from `config`: the review is the service's own
 * resolution of every path against its config, so each path lands in exactly
 * the technique that would have applied to it, with its settings.
 *
 * A path the suggestion left to its default (`matched_by: "<default>"`) goes
 * into Suppression explicitly. The service's default is to remove, but on this
 * page a field with no technique is released, so leaving it unassigned would
 * quietly turn "removed" into "released unchanged".
 *
 * `free_text` is only ever produced for NER-scrubbed paths, which this UI never
 * declares, so it is not represented.
 */
export function nestedResultToForm(
	review: ReadonlyArray<{ path: string; action: string; matched_by?: string; params?: Record<string, unknown> }>,
	keyOf: (path: string) => string
): NestedFormSeed {
	const lists: Partial<Record<NestedTechnique, string[]>> = {};
	const masking_params: Slice = {};
	const encrypt_params: Slice = {};

	for (const row of review) {
		const technique = suggestedTechnique(row);
		if (!technique) continue;
		(lists[technique] ??= []).push(row.path);
		const p = row.params ?? {};
		const key = keyOf(row.path);
		if (technique === "masking") {
			const params: Slice = {};
			if (typeof p.masking_char === "string" && p.masking_char) params.masking_char = p.masking_char;
			if (Array.isArray(p.characters_to_mask) && p.characters_to_mask.length) {
				params.characters_to_mask = p.characters_to_mask.filter((i) => typeof i === "number");
			}
			if (Array.isArray(p.regex_patterns) && p.regex_patterns.length) params.regex_patterns = p.regex_patterns;
			masking_params[key] = params;
		} else if (technique === "encrypt") {
			encrypt_params[key] = { format_preserving: Boolean(p.format_preserving) };
		}
	}

	const operations = NESTED_TECHNIQUES.filter((t) => (lists[t]?.length ?? 0) > 0);
	return {
		operations,
		slice: { ...lists, masking_params, encrypt_params },
	};
}

/**
 * The form, as the SKALD `nested_json` config the enclave runs.
 *
 * Every rule is an exact path. Fixed keys are not the user's to set:
 * `default_action` is always "suppress" (default-deny — a key the data grows
 * later is removed until someone decides otherwise), and `input_path` is where
 * the enclave stages the input.
 */
export function buildNestedSkaldConfig(
	values: Record<string, any>,
	keyOf: (path: string) => string,
	transformMasking: (columns: string[], params: Record<string, any>) => unknown[],
	/** Every path in the dataset; those with no technique are released, via `keep`. */
	allPaths: readonly string[]
): Record<string, unknown> {
	const dataType: string = values?.data_type;
	const slice: Slice = values?.[dataType] ?? {};
	const ops: string[] = Array.isArray(values?.operations) ? values.operations : [];
	const active = (t: NestedTechnique) => (ops.includes(t) ? listOf(slice[t]) : []);
	const param = (map: string, path: string) => (slice[map] as Slice | undefined)?.[keyOf(path)];

	const section: Record<string, unknown> = {
		nested_json: true,
		dry_run: false,
		input_path: NESTED_INPUT_PATH,
		output_path: dataType,
		output_directory: "output",
		default_action: "suppress",
	};
	// Released unchanged: every path no technique names. Listed, because SKALD's
	// nested mode removes anything the config does not mention. A path that only
	// appears in data beyond the sample is still removed (default_action), which
	// is the safe way round for a field nobody has looked at.
	const assigned = new Set(NESTED_TECHNIQUES.flatMap((t) => active(t)));
	const keep = allPaths.filter((p) => !assigned.has(p));
	if (keep.length) section.keep = keep;
	for (const t of ["suppress", "hashing_with_salt", "charcloak"] as const) {
		if (active(t).length) section[t] = active(t);
	}
	if (active("masking").length) {
		// The tabular builder, so a path's masking entry is exactly what the
		// same settings produce for a CSV column; SKALD parses both the same way.
		const byPath = Object.fromEntries(active("masking").map((p) => [p, param("masking_params", p) ?? {}]));
		section.masking = transformMasking(active("masking"), byPath);
	}
	if (active("tokenization").length) {
		section.tokenization = active("tokenization").map((column) => ({ column, prefix: "TK-", digits: 8 }));
	}
	if (active("encrypt").length) {
		section.encrypt = active("encrypt").map((p) => ({
			[p]: { format_preserving: Boolean((param("encrypt_params", p) as Slice | undefined)?.format_preserving) },
		}));
	}
	return { data_type: dataType, [dataType]: section };
}

/**
 * The form technique a suggestion row puts its path in; null for a path the
 * suggestion releases unchanged. Its default (removal) counts as Suppression.
 */
export function suggestedTechnique(row: { action: string; matched_by?: string }): NestedTechnique | null {
	if (row.matched_by === "<default>") return "suppress";
	return ACTION_TO_TECHNIQUE[row.action] ?? null;
}

// ── Output ───────────────────────────────────────────────────────────────────

/** The `nested_json` section of a submitted config, or null for any other config. */
export function nestedSection(config: unknown): Record<string, any> | null {
	const c = config as Record<string, any> | null;
	const section = c && typeof c.data_type === "string" ? c[c.data_type] : null;
	return section && typeof section === "object" && section.nested_json === true ? section : null;
}

/**
 * Path → technique, read from the config that was submitted rather than from
 * the live form, so it still describes the run after a reload or from history.
 * `keep` is reported as "keep" (released unchanged).
 */
export function nestedConfigTechniques(section: Record<string, any>): Record<string, string> {
	const out: Record<string, string> = {};
	const list = (k: string) => listOf(section?.[k]);
	list("keep").forEach((p) => (out[p] = "keep"));
	list("suppress").forEach((p) => (out[p] = "suppress"));
	list("hashing_with_salt").forEach((p) => (out[p] = "hashing_with_salt"));
	list("charcloak").forEach((p) => (out[p] = "charcloak"));
	for (const m of Array.isArray(section?.masking) ? section.masking : []) {
		if (typeof m?.column === "string") out[m.column] = "masking";
	}
	for (const t of Array.isArray(section?.tokenization) ? section.tokenization : []) {
		if (typeof t?.column === "string") out[t.column] = "tokenization";
	}
	for (const e of Array.isArray(section?.encrypt) ? section.encrypt : []) {
		if (typeof e === "string") out[e] = "encrypt";
		else if (e && typeof e === "object") Object.keys(e).forEach((p) => (out[p] = "encrypt"));
	}
	return out;
}

/**
 * Why an output that is supposed to be the de-identified documents plainly is
 * not, or null when it looks like them.
 *
 * Until the enclave manager returns nested_json documents, it uploads a
 * top-level file from the output directory instead, which can be the run's
 * hash salt (`{"hash_salt": …}`). That file reverses every hashed value, so it
 * must not be presented, or passed on, as the anonymised dataset.
 */
export function nestedOutputProblem(
	beforeRows: readonly Record<string, unknown>[],
	afterRows: readonly Record<string, unknown>[]
): "key-material" | "unrelated" | null {
	if (afterRows.some((r) => r && typeof r === "object" && ("hash_salt" in r || "token_vault" in r))) {
		return "key-material";
	}
	const before = new Set(beforeRows.flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : [])));
	const after = afterRows.flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : []));
	if (before.size && after.length && !after.some((k) => before.has(k))) return "unrelated";
	return null;
}

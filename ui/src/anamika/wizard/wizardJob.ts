/**
 * Turning what the wizard already knows into an AO job. Nothing here asks the
 * user anything new: the application, the config and the protected columns are
 * read off the same state the middleware path sends.
 */
import { buildDicomConfig } from "@/utils/dicomConfig";
import { buildSkaldImageConfig, readSkaldImageState } from "@/utils/skaldImageConfig";
import { fhirSection } from "@/utils/fhirConfig";
import { nestedSection } from "@/utils/nestedJson";
import { usesAnamika } from "../anamikaConfig";
import { configNeedsNer } from "@/utils/needsNer";
import { ANAMIKA_NER } from "@/environments/environments";
import type { ApplicationId, KeyKind } from "../bundle/manifest";
import type { JobRequest } from "../ao/aoClient";
import type { FilesLayout } from "../transfer/download";
import type { WizardFormat } from "../prep/wizardInput";

export interface WizardState {
	/** final-form values: what the Data and technique steps hold. */
	values: any;
	/** The merged SKALD/DP config the Summary step stored (the one the middleware path sends). */
	formValues: any;
	format: WizardFormat | null | undefined;
	datasetName?: string | null;
	datasetFileName?: string | null;
}

/** Which application the wizard's choices amount to. */
export function wizardApplication(s: Pick<WizardState, "values" | "formValues" | "format">): ApplicationId {
	if (s.values?.operations?.includes?.("dp")) return "dp";
	if (s.format === "dicom") return "skald_dicom";
	if (s.format === "image") return "skald_image";
	if (fhirSection(s.formValues)) return "fhir_bundle";
	if (nestedSection(s.formValues)) return "nested_json";
	return "kanon";
}

/**
 * The AO path is used for a wizard run only when the application is switched on
 * in this build AND the data is a local file or folder (the AO path uploads from
 * the browser; a cloud URL source keeps the standard path, or flow B). A config that needs free-text NER
 * also keeps the standard path unless NER is switched on for the AO in this build (VITE_ANAMIKA_NER).
 */
export const wizardUsesAo = (s: WizardState, hasLocalData: boolean, url?: string, apps?: string[], ner: boolean = ANAMIKA_NER) =>
	hasLocalData && usesAnamika(wizardApplication(s), url, apps) && (ner || !wizardNeedsNer(s));

/** Same rule the middleware path uses to ask for the NER TEE (utils/needsNer.ts). */
export const wizardNeedsNer = (s: Pick<WizardState, "formValues">) => {
	try {
		return configNeedsNer(new TextEncoder().encode(JSON.stringify(s.formValues ?? null)));
	} catch {
		return false;
	}
};

export const dataTypeFor = (app: ApplicationId, format: WizardFormat | null | undefined): JobRequest["data_type"] | undefined => {
	if (app === "fhir_bundle") return "fhir";
	if (format === "csv" || format === "dicom" || format === "image") return format;
	if (format === "excel") return "xlsx";
	if (format === "json") return "json";
	return undefined;
};

/** What the VM reads as the application's config, built exactly as each middleware submit builds it. */
export function wizardConfig(app: ApplicationId, s: WizardState): Record<string, unknown> {
	if (app === "skald_dicom") {
		return buildDicomConfig(s.values?.[s.values?.data_type], s.datasetName || "dicom", s.datasetFileName || "") as unknown as Record<string, unknown>;
	}
	if (app === "skald_image") {
		return buildSkaldImageConfig(readSkaldImageState(s.values?.[s.values?.data_type]?.skald_image)) as unknown as Record<string, unknown>;
	}
	if (!s.formValues || typeof s.formValues !== "object") throw new Error("The configuration is not ready. Go back to the Summary step.");
	return s.formValues as Record<string, unknown>;
}

export interface ProtectedColumn {
	/** The key's name exactly as the contract files it: a column, a FHIR path or `code:<glob>`, `hash_salt`, a nested path pattern. */
	column: string;
	/** Origin table of the column in a multi-table bundle (see originOf). */
	table?: string;
	kind: KeyKind;
	technique: "hashing_with_salt" | "encrypt" | "fpe" | "tokenization";
	/** Plain-words label when `column` is a contract name rather than something the user knows. */
	label?: string;
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * Where a column of the joined table came from, as the contract names a per-job
 * key (`<table>/<column>`): a join column shared by sheets is one key named after
 * the left sheet, and a clashing non-key column comes back suffixed `_x` (left
 * sheet) or `_y` (right sheet), so `note_y` is the right sheet's `note`. A column
 * no sheet has keeps no table. A single table needs no placement.
 */
export function originOf(
	column: string,
	tables: { name: string; header: string[] }[],
	joins: { left: string; right: string; on?: string[] }[] = []
): { table?: string; column: string } {
	if (tables.length < 2) return { column };
	const has = (t: string, c: string) => tables.find((x) => x.name === t)?.header.includes(c) ?? false;
	const isKey = (c: string) => joins.some((j) => (j.on ?? []).includes(c));
	const m = /^(.*)_([xy])$/.exec(column);
	if (m && !tables.some((t) => t.header.includes(column)) && !isKey(m[1])) {
		const [, base, side] = m;
		const j = joins.find((x) => has(x.left, base) && has(x.right, base));
		if (j) return { table: side === "x" ? j.left : j.right, column: base };
	}
	if (isKey(column)) {
		const j = joins.find((x) => (x.on ?? []).includes(column) && has(x.left, column));
		if (j) return { table: j.left, column };
	}
	const t = tables.find((x) => x.header.includes(column))?.name;
	return t ? { table: t, column } : { column };
}

/**
 * The keys a job needs the user to choose, with the key kind each needs, named as
 * the contract names them so the manifest's `keys` entries match what the
 * application asks for:
 *  - tabular SKALD: hashing -> an HMAC salt, encryption -> an AES key (an FPE key
 *    when format-preserving), tokenisation -> a vault key, per column, placed in
 *    its origin table when several tables are joined;
 *  - FHIR: one HMAC salt per hashing rule path and per `code:<glob>` hashing code
 *    rule. The resource id and output-name keys stay per job (nothing to choose);
 *  - nested JSON: the single `hash_salt` for every hashed path, and an AES/FPE key
 *    per encrypt path pattern.
 */
export function protectedColumns(config: any, tables: { name: string; header: string[] }[] = []): ProtectedColumn[] {
	const dt = config?.data_type;
	const sec = typeof dt === "string" ? config?.[dt] : null;
	if (!sec || typeof sec !== "object") return [];
	const out: ProtectedColumn[] = [];
	const push = (p: ProtectedColumn) => {
		if (!out.some((o) => o.column === p.column && o.table === p.table && o.kind === p.kind)) out.push(p);
	};

	if (sec.fhir_bundle === true) {
		for (const path of list(sec.hashing_with_salt)) push({ column: path, kind: "hmac_salt", technique: "hashing_with_salt" });
		// code_rules is one block, or a list of blocks of which only the unscoped one hashes.
		const blocks = Array.isArray(sec.code_rules) ? sec.code_rules : sec.code_rules ? [sec.code_rules] : [];
		for (const b of blocks) {
			for (const glob of list(b?.hashing_with_salt)) push({ column: `code:${glob}`, kind: "hmac_salt", technique: "hashing_with_salt" });
		}
		return out;
	}

	const nested = sec.nested_json === true;
	const joins: { left: string; right: string; on?: string[] }[] = Array.isArray(sec.sheet_joins) ? sec.sheet_joins : [];
	const add = (column: string, kind: KeyKind, technique: ProtectedColumn["technique"]) => {
		const o = nested ? { column } : originOf(column, tables, joins);
		push({ column: o.column, kind, technique, ...(o.table ? { table: o.table } : {}) });
	};
	if (nested) {
		// SKALD files one salt for every hashed path of a nested document set.
		if (list(sec.hashing_with_salt).length) {
			push({ column: "hash_salt", kind: "hmac_salt", technique: "hashing_with_salt", label: "All hashed paths" });
		}
	} else for (const c of list(sec.hashing_with_salt)) add(c, "hmac_salt", "hashing_with_salt");
	for (const e of Array.isArray(sec.encrypt) ? sec.encrypt : []) {
		if (typeof e === "string") add(e, "aes_key", "encrypt");
		else if (e && typeof e === "object") {
			for (const [c, p] of Object.entries(e as Record<string, any>)) p?.format_preserving ? add(c, "fpe_key", "fpe") : add(c, "aes_key", "encrypt");
		}
	}
	for (const t of Array.isArray(sec.tokenization) ? sec.tokenization : []) {
		if (typeof t === "string") add(t, "vault_key", "tokenization");
		else if (typeof t?.column === "string") add(t.column, "vault_key", "tokenization");
	}
	return out;
}

/** How the result comes back: a folder is an archive, nested JSON documents are rejoined, a lone file stays itself. */
export const outputLayout = (app: ApplicationId, folder: boolean): FilesLayout =>
	folder ? "zip" : app === "nested_json" ? "json-array" : "single";

export const TECHNIQUE_LABEL: Record<ProtectedColumn["technique"], string> = {
	hashing_with_salt: "Hashing", encrypt: "Encryption", fpe: "Format-preserving encryption", tokenization: "Tokenisation",
};

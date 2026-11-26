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
 * the browser; a cloud URL source keeps the standard path, or flow B).
 */
export const wizardUsesAo = (s: WizardState, hasLocalData: boolean, url?: string, apps?: string[]) =>
	hasLocalData && usesAnamika(wizardApplication(s), url, apps);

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

export interface ProtectedColumn { column: string; table?: string; kind: KeyKind; technique: "hashing_with_salt" | "encrypt" | "fpe" | "tokenization" }

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * The columns whose technique needs a key, with the key kind each needs:
 * hashing -> an HMAC salt, encryption -> an AES key (an FPE key when the column
 * is format-preserving), tokenisation -> a vault key. Read from the config's
 * data-type section, which for nested JSON holds paths in the same lists.
 * FHIR is not listed: its rules are path globs, not named columns, so it keeps
 * a per-job key for everything.
 *
 * `tables` places a column in the first sheet that has it (a joined multi-sheet
 * run names columns across sheets); a single table needs no placement.
 */
export function protectedColumns(config: any, tables: { name: string; header: string[] }[] = []): ProtectedColumn[] {
	const dt = config?.data_type;
	const sec = typeof dt === "string" ? config?.[dt] : null;
	if (!sec || typeof sec !== "object" || sec.fhir_bundle === true) return [];
	const where = (c: string) => (tables.length > 1 ? tables.find((t) => t.header.includes(c))?.name : undefined);
	const out: ProtectedColumn[] = [];
	const add = (column: string, kind: KeyKind, technique: ProtectedColumn["technique"]) => {
		const table = where(column);
		if (!out.some((o) => o.column === column && o.table === table && o.kind === kind)) out.push({ column, kind, technique, ...(table ? { table } : {}) });
	};
	for (const c of list(sec.hashing_with_salt)) add(c, "hmac_salt", "hashing_with_salt");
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

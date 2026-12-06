/**
 * What the wizard picked, as a bundle input.
 *
 * The wizard has already decided the data's kind (Data step), so this does not
 * re-detect from names the way the standalone page does:
 *   - a tabular file (CSV, or every sheet of a workbook) is rows, one table per
 *     sheet: that is also how the wizard's sheet_joins reach the VM, since they
 *     name sheets;
 *   - a folder of CSV/Excel files is rows too: one table per file (a sheet each for Excel);
 *   - any other folder, a DICOM/image file, a FHIR Bundle or any other JSON is files,
 *     one part per file with its relative path;
 *   - nested JSON is files with one part per DOCUMENT: an array or NDJSON file
 *     is split into its documents so each is processed (and can fail) alone.
 */
import type { ApplicationId, SourceFormat } from "../bundle/manifest";
import type { PrepInput } from "./bundlePrep";
import { prepareInputs, tabularRows } from "./prepareInputs";

export type WizardFormat = "csv" | "excel" | "json" | "dicom" | "image";

export interface WizardInputSpec {
	app: ApplicationId;
	format: WizardFormat;
	/** A single picked file (or the sample, when `folderEntries` is set). */
	file?: File;
	/** The data is a folder; `folderEntries` must then say which files. Never fall back to the sample. */
	folder?: boolean;
	/** A picked folder, as collectFolder returned it. */
	folderEntries?: { path: string; file: File }[];
}

const SOURCE: Record<WizardFormat, SourceFormat> = { csv: "csv", excel: "xlsx", json: "json", dicom: "dicom", image: "image" };

/** Above this a JSON file is not parsed whole to split it; it goes up as one document. */
export const MAX_SPLIT_BYTES = 256 * 1024 * 1024;

const stem = (n: string) => n.replace(/^.*\//, "").replace(/\.[^.]+$/, "") || "documents";
const pad5 = (n: number) => String(n).padStart(5, "0");

/** Array -> its elements; NDJSON -> its lines; any other JSON -> itself. Null when it cannot be told apart. */
export function splitJsonDocuments(text: string): unknown[] | null {
	const t = text.trim();
	if (!t) return null;
	try {
		const v = JSON.parse(t);
		return Array.isArray(v) ? v : [v];
	} catch { /* maybe NDJSON */ }
	const docs: unknown[] = [];
	for (const line of t.split(/\r?\n/)) {
		if (!line.trim()) continue;
		try { docs.push(JSON.parse(line)); } catch { return null; }
	}
	return docs.length ? docs : null;
}

export async function prepareWizardInput(spec: WizardInputSpec): Promise<PrepInput> {
	const sourceFormat = SOURCE[spec.format];
	if (spec.folder && !spec.folderEntries?.length) {
		throw new Error("The selected folder is no longer available. Go back to the Data step and choose it again.");
	}
	if (spec.folderEntries?.length) {
		// A folder of CSV/Excel files is tables, one per file (a sheet each for Excel), never
		// kind files: k-anonymisation and joins need rows, and the Data step already said so.
		if (spec.format === "csv" || spec.format === "excel") {
			return tabularRows(spec.folderEntries.map((e) => ({ name: e.path, blob: e.file })));
		}
		return {
			kind: "files", sourceFormat,
			files: spec.folderEntries.map((e) => ({ path: e.path, blob: e.file, mediaType: e.file.type || undefined })),
		};
	}
	const file = spec.file;
	if (!file) throw new Error("The selected file is no longer available. Go back to the Data step and choose it again.");

	if (spec.format === "csv" || spec.format === "excel") return prepareInputs([file]);

	if (spec.app === "nested_json" && file.size <= MAX_SPLIT_BYTES) {
		const docs = splitJsonDocuments(await file.text());
		if (!docs) throw new Error(`${file.name} is not valid JSON or NDJSON.`);
		if (docs.length > 1) {
			const dir = stem(file.name);
			return {
				kind: "files", sourceFormat: "json",
				files: docs.map((d, i) => ({ path: `${dir}/doc-${pad5(i)}.json`, blob: new Blob([JSON.stringify(d)], { type: "application/json" }), mediaType: "application/json" })),
			};
		}
	}
	return { kind: "files", sourceFormat, files: [{ path: file.name, blob: file, mediaType: file.type || undefined }] };
}

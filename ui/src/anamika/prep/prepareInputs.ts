/**
 * Turns what the user picked (files, a folder, a workbook) into a PrepInput.
 *
 * Tabular inputs become one table per CSV file or Excel sheet; that is also how
 * a join is expressed (several tables in one bundle). Everything that is not
 * tabular (DICOM, images, PDFs, JSON documents) is "files": one part per file,
 * keeping its relative path so the output can mirror the input layout.
 */
import { workbookToCsvTables } from "./excel";
import type { PrepInput } from "./bundlePrep";
import type { SourceFormat } from "../bundle/manifest";

export type PickedFile = File & { webkitRelativePath?: string };

const ext = (n: string) => (n.split(".").pop() ?? "").toLowerCase();
const stem = (n: string) => n.replace(/^.*\//, "").replace(/\.[^.]+$/, "") || "table";

export function detectSourceFormat(name: string): SourceFormat {
	switch (ext(name)) {
		case "csv": case "tsv": case "txt": return "csv";
		case "xlsx": case "xls": return "xlsx";
		case "json": return "json";
		case "ndjson": case "jsonl": return "ndjson";
		case "dcm": case "dicom": return "dicom";
		case "png": case "jpg": case "jpeg": case "tif": case "tiff": return "image";
		case "pdf": return "pdf";
		case "docx": return "docx";
		default: return "other";
	}
}

const uniqueName = (taken: Set<string>, base: string) => {
	let n = base;
	for (let i = 2; taken.has(n); i++) n = `${base}_${i}`;
	taken.add(n);
	return n;
};

export async function prepareInputs(
	picked: PickedFile[],
	opts: { folder?: boolean } = {}
): Promise<PrepInput> {
	if (!picked.length) throw new Error("Nothing selected.");
	const formats = new Set(picked.map((f) => detectSourceFormat(f.name)));
	// DICOM scanner exports are often extension-less; inside a folder, treat the lot as files.
	if (opts.folder || (!formats.has("csv") && !formats.has("xlsx"))) {
		const fmt: SourceFormat = formats.size === 1 ? [...formats][0] : opts.folder ? "other" : [...formats][0];
		return {
			kind: "files",
			sourceFormat: fmt,
			files: picked.map((f) => ({
				path: f.webkitRelativePath || f.name,
				blob: f,
				mediaType: f.type || undefined,
			})),
		};
	}
	const taken = new Set<string>();
	const tables: { name: string; blob: Blob }[] = [];
	let source: SourceFormat = "csv";
	for (const f of picked) {
		const fmt = detectSourceFormat(f.name);
		if (fmt === "xlsx") {
			source = "xlsx";
			for (const t of await workbookToCsvTables(f)) {
				tables.push({ name: uniqueName(taken, picked.length > 1 ? `${stem(f.name)}.${t.name}` : t.name), blob: t.blob });
			}
		} else if (fmt === "csv") {
			tables.push({ name: uniqueName(taken, stem(f.name)), blob: f });
		} else {
			throw new Error(`${f.name}: cannot mix ${fmt} with tabular files in one job.`);
		}
	}
	return { kind: "rows", sourceFormat: source, tables };
}

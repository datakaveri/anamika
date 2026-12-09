import * as XLSX from "xlsx";
import { readWorkbookSheets } from "@/utils/joinSheets";

/** What the output page knows about a returned file. */
export type OutputFormat = "csv" | "json" | "excel" | "archive" | "other";

/** What a returned file is, from its name — the only signal the browser has. */
export const outputFormatOf = (name: string): OutputFormat =>
	/\.(tar|zip)$/i.test(name)
		? "archive"
		: /\.xlsx?$/i.test(name)
		? "excel"
		: /\.json$/i.test(name)
		? "json"
		: /\.csv$/i.test(name)
		? "csv"
		: "other";

export const FORMAT_LABEL: Record<string, string> = { csv: "CSV", json: "JSON", excel: "Excel" };

/** Every sheet of a returned workbook, each cut to its first `maxRows` rows. */
export async function readOutputWorkbook(
	blob: Blob,
	maxRows: number
): Promise<{ name: string; rows: Record<string, unknown>[] }[]> {
	const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: "array" });
	return readWorkbookSheets(wb).map((sh) => ({ name: sh.name, rows: sh.rows.slice(0, maxRows) }));
}

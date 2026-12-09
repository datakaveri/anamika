/**
 * Excel <-> CSV tables. One CSV per sheet, so a multi-sheet workbook arrives as
 * several tables (which is also how joins are expressed) and the output can be
 * converted back to a workbook with the same sheets.
 *
 * Limit worth knowing: the xlsx library reads a whole workbook into memory, so
 * the "one part in memory" bound applies after this step, not during it. Large
 * tables should be supplied as CSV.
 */
import * as XLSX from "xlsx";
import { recordBatches } from "./csvStream";

/** All records of a header-included CSV; the xlsx library needs the whole table anyway. */
async function allRecords(blob: Blob): Promise<string[][]> {
	const rows: string[][] = [];
	for await (const b of recordBatches(blob)) rows.push(...b.rows);
	return rows;
}

export async function workbookToCsvTables(file: Blob): Promise<{ name: string; blob: Blob }[]> {
	const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", cellDates: true });
	const out: { name: string; blob: Blob }[] = [];
	for (const name of wb.SheetNames) {
		const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name], { FS: ",", RS: "\n", blankrows: false });
		if (csv.trim() === "") continue; // an empty sheet has no header to describe
		out.push({ name, blob: new Blob([csv], { type: "text/csv" }) });
	}
	if (!out.length) throw new Error("The workbook has no sheet with data.");
	return out;
}

/** Excel sheet names: max 31 chars, none of []:*?/\ , unique. */
export function safeSheetNames(names: string[]): string[] {
	const used = new Set<string>();
	return names.map((n) => {
		let base = n.replace(/[\[\]:*?/\\]/g, "_").slice(0, 31) || "Sheet";
		let cand = base;
		for (let i = 2; used.has(cand.toLowerCase()); i++) cand = base.slice(0, 31 - String(i).length - 1) + "_" + i;
		used.add(cand.toLowerCase());
		return cand;
	});
}

/** Output CSV (header first) per table -> .xlsx bytes. */
export async function csvTablesToWorkbook(tables: { name: string; csv: Blob }[]): Promise<Uint8Array> {
	const wb = XLSX.utils.book_new();
	const names = safeSheetNames(tables.map((t) => t.name));
	for (let i = 0; i < tables.length; i++) {
		const rows = await allRecords(tables[i].csv);
		XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), names[i]);
	}
	return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

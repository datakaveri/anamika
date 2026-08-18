import * as XLSX from "xlsx";
import { detectColumnType } from "@/utils/detectColumnTypes";

export interface SheetData {
	name: string;
	rows: Record<string, unknown>[];
}

/**
 * Read every sheet in a workbook as-is — no merging/joining. The backend
 * performs the actual multi-sheet join (on a key the user selects here, or
 * auto-detects as a fallback); the UI only reads and displays each sheet.
 */
export function readWorkbookSheets(wb: XLSX.WorkBook): SheetData[] {
	return wb.SheetNames.map((name) => ({
		name,
		rows: XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[name], {
			defval: "",
		}),
	}));
}

/**
 * Ordered union of column names across all sheets, so the K-Anon config can
 * target any column from any sheet (the backend joins sheets before applying
 * the config). Does not merge or align rows.
 */
export function unionColumns(sheets: SheetData[]): string[] {
	const ordered: string[] = [];
	const seen = new Set<string>();
	sheets.forEach(({ rows }) => {
		(rows.length ? Object.keys(rows[0]) : []).forEach((c) => {
			if (!seen.has(c)) {
				seen.add(c);
				ordered.push(c);
			}
		});
	});
	return ordered;
}

/**
 * Columns present in every sheet — candidate join keys. Not required (the
 * user may pick any column as a join key; the backend falls back to
 * auto-detection if none is selected), but useful to suggest good defaults.
 */
export function commonColumns(sheets: SheetData[]): string[] {
	if (sheets.length === 0) return [];
	const sets = sheets.map(
		({ rows }) => new Set(rows.length ? Object.keys(rows[0]) : [])
	);
	return [...sets[0]].filter((c) => sets.every((s) => s.has(c)));
}

/**
 * Detect a type per column across all sheets — each column is sampled from
 * whichever sheet actually contains it, since rows are never merged. A column
 * present in more than one sheet (e.g. a join key) is sampled from the first
 * sheet it appears in.
 */
export function columnTypesAcrossSheets(
	sheets: SheetData[]
): Record<string, "int" | "float" | "string"> {
	const types: Record<string, "int" | "float" | "string"> = {};
	sheets.forEach(({ rows }) => {
		if (!rows.length) return;
		Object.keys(rows[0]).forEach((col) => {
			if (col in types) return;
			types[col] = detectColumnType(rows, col);
		});
	});
	return types;
}

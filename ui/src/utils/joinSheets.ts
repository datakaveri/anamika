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

export interface SheetJoinStep {
	left: string;
	right: string;
	on: string[];
	how: "outer";
}

/**
 * The user's join key, as the `sheet_joins` SKALD actually reads.
 *
 * The Data step used to send the choice as top-level `join_keys`, which SKALD
 * never reads. With no `sheet_joins` it auto-merges the sheets (stacked, or a
 * LEFT JOIN on every shared column) into one table, and since restoring the
 * original sheets is only possible for an explicit `sheet_joins`, every
 * multi-sheet workbook came back as a single sheet.
 *
 * Every other sheet is joined onto the first: SKALD accumulates each step into
 * its `left` sheet. `outer`, not SKALD's default `left`, so rows of a later
 * sheet with no match in the first are kept, and come back in their own sheet
 * when the workbook is restored.
 *
 * A key every sheet does not have would fail the run inside the enclave, so it
 * is reported here instead.
 */
export function buildSheetJoins(
	sheets: ReadonlyArray<{ name: string; rows: ReadonlyArray<Record<string, unknown>> }>,
	joinKeys: readonly string[]
): { sheetJoins: SheetJoinStep[]; problem: string | null } {
	if (sheets.length < 2 || joinKeys.length === 0) return { sheetJoins: [], problem: null };
	const columnsOf = (rows: ReadonlyArray<Record<string, unknown>>) => new Set(rows.flatMap((r) => Object.keys(r)));
	const missing = sheets
		.map((sh) => ({ sheet: sh.name, keys: joinKeys.filter((k) => !columnsOf(sh.rows).has(k)) }))
		.filter((m) => m.keys.length > 0);
	if (missing.length) {
		const detail = missing.map((m) => `"${m.sheet}" has no ${m.keys.map((k) => `"${k}"`).join(", ")}`).join("; ");
		return {
			sheetJoins: [],
			problem: `The join key must be a column in every sheet: ${detail}. Choose a different join key on the Data step.`,
		};
	}
	const [first, ...rest] = sheets;
	return {
		sheetJoins: rest.map((sh) => ({ left: first.name, right: sh.name, on: [...joinKeys], how: "outer" })),
		problem: null,
	};
}

/**
 * Preview a large file from its first few bytes only.
 *
 * The normal upload path calls Papa.parse(file) with no `preview` option, which
 * materialises the ENTIRE file as an array of JS row objects and only slices for
 * display afterwards. That is fine for a few-MB sample and fatal for a 100 MB
 * dataset — the object overhead alone runs to roughly 0.8-1.5 GB and kills the
 * tab. Direct-upload mode therefore previews from a head slice and never parses
 * the whole file: the bytes are streamed to the enclave, not analysed here.
 */

import Papa from "papaparse";
import { sha256Hex } from "@/utils/cryptoUtils";

export interface HeadPreview {
	rows: Record<string, unknown>[];
	columns: string[];
	/** Estimated from the head sample — the whole file is never counted. */
	estimatedRowCount: number | null;
}

/** SHA-256 of the first `bytes` of a file — identity check when resuming. */
export async function hashFileHead(file: File, bytes: number): Promise<string> {
	const head = await file.slice(0, Math.min(bytes, file.size)).arrayBuffer();
	return sha256Hex(head);
}

async function readHeadText(file: Blob, bytes: number): Promise<string> {
	const buf = await file.slice(0, Math.min(bytes, file.size)).arrayBuffer();
	// `fatal: false` so a multi-byte character split by the slice boundary
	// degrades to a replacement char instead of throwing.
	return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

export async function previewCsvHead(
	file: Blob,
	headBytes: number,
	maxRows: number
): Promise<HeadPreview> {
	const text = await readHeadText(file, headBytes);
	const truncated = file.size > headBytes;

	// Drop everything after the last newline: with a truncated read the final
	// line is almost certainly a partial record.
	const lastNewline = text.lastIndexOf("\n");
	const safeText = truncated && lastNewline > 0 ? text.slice(0, lastNewline) : text;

	const parsed = Papa.parse<Record<string, unknown>>(safeText, {
		header: true,
		skipEmptyLines: true,
		preview: maxRows,
	});

	const rows = (parsed.data || []).filter((r) => r && Object.keys(r).length > 0);
	const columns = parsed.meta?.fields ?? (rows.length ? Object.keys(rows[0]) : []);

	// Estimate total rows from the average line length in the sample. Explicitly
	// an estimate — shown as "~N" so nobody mistakes it for an exact count.
	let estimatedRowCount: number | null = null;
	const sampledLines = safeText.split("\n").length - 1; // minus header
	if (truncated && sampledLines > 0) {
		const bytesPerRow = safeText.length / sampledLines;
		estimatedRowCount = bytesPerRow > 0 ? Math.round(file.size / bytesPerRow) : null;
	} else if (!truncated) {
		estimatedRowCount = sampledLines;
	}

	return { rows, columns, estimatedRowCount };
}

/**
 * Pull the first few objects out of a JSON array without parsing the whole file.
 *
 * JSON has no record separator, so this walks the head slice tracking brace depth
 * (and string/escape state, so braces inside string values don't confuse it) and
 * JSON.parse()s each complete top-level object it closes.
 */
export async function previewJsonHead(
	file: Blob,
	headBytes: number,
	maxRows: number
): Promise<HeadPreview> {
	const text = await readHeadText(file, headBytes);

	const start = text.indexOf("[");
	if (start === -1) {
		// Not an array at the top level — fall back to parsing the head as a whole
		// object, which only works for files small enough to fit in the slice.
		try {
			const parsed = JSON.parse(text);
			const arr = Object.values(parsed).find(
				(v) => Array.isArray(v) && v.length > 0 && typeof v[0] === "object"
			) as Record<string, unknown>[] | undefined;
			const rows = (arr ?? []).slice(0, maxRows);
			return {
				rows,
				columns: rows.length ? Object.keys(rows[0]) : [],
				estimatedRowCount: arr?.length ?? null,
			};
		} catch {
			throw new Error(
				"Could not read the start of this JSON file. Expected an array of records."
			);
		}
	}

	const rows: Record<string, unknown>[] = [];
	let depth = 0;
	let objectStart = -1;
	let inString = false;
	let escaped = false;

	for (let i = start + 1; i < text.length && rows.length < maxRows; i++) {
		const ch = text[i];

		if (inString) {
			if (escaped) escaped = false;
			else if (ch === "\\") escaped = true;
			else if (ch === '"') inString = false;
			continue;
		}
		if (ch === '"') {
			inString = true;
			continue;
		}
		if (ch === "{") {
			if (depth === 0) objectStart = i;
			depth++;
		} else if (ch === "}") {
			depth--;
			if (depth === 0 && objectStart >= 0) {
				try {
					rows.push(JSON.parse(text.slice(objectStart, i + 1)));
				} catch {
					/* partial or malformed object at the slice boundary — stop cleanly */
					break;
				}
				objectStart = -1;
			}
		}
	}

	if (rows.length === 0) {
		throw new Error(
			"Could not read any records from the start of this JSON file. Expected an array of objects."
		);
	}

	// Union the keys across sampled rows — records are often not uniform.
	const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));

	let estimatedRowCount: number | null = null;
	if (file.size > headBytes) {
		const consumed = text.length;
		const bytesPerRow = consumed / rows.length;
		estimatedRowCount = bytesPerRow > 0 ? Math.round(file.size / bytesPerRow) : null;
	} else {
		estimatedRowCount = rows.length;
	}

	return { rows, columns, estimatedRowCount };
}

export function formatEstimatedRows(count: number | null, exact: boolean): string {
	if (count === null) return "—";
	return exact ? count.toLocaleString() : `~${count.toLocaleString()}`;
}

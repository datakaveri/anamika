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

export interface CsvScanSample {
	/** What to send: the original file when it already fits, a head slice otherwise. */
	file: File;
	/** True when the file was cut down, i.e. the agent will not see all of it. */
	sampled: boolean;
	/** Data rows in the sample. Null when the file was sent whole and never counted. */
	sampledRows: number | null;
	/** Estimated rows in the source. Null when the file was sent whole. */
	estimatedTotalRows: number | null;
}

/** Data lines in a chunk of CSV text, header excluded. */
function countDataRows(text: string): number {
	return Math.max(text.split("\n").length - 1, 0);
}

/**
 * Cut a CSV down to a head slice that fits the /privacy/scan body limit.
 *
 * A file already under `maxBytes` is returned untouched — no decode, no
 * re-encode, and the agent gets every row. `maxRows` deliberately does NOT
 * apply to that case: those rows cost nothing against the server limit, and
 * more distinct values is strictly better for the hierarchies the agent builds.
 * `maxRows` exists to bound the slice taken from a file that is over the limit,
 * so an oversized dataset ships ~20k rows rather than blindly filling 32 MB.
 *
 * Only a file over the limit is cut, and it is cut by slicing bytes rather than
 * by parsing: a full Papa.parse of a 100 MB CSV is the exact allocation this
 * module exists to avoid.
 *
 * Sizing is two-pass. A small probe gives bytes-per-row, which sets the real
 * slice so it carries roughly `maxRows` rather than however many rows happen to
 * fit in `maxBytes`. `maxBytes` is still a hard clamp — it is the cap the server
 * enforces with a 413 — while `maxRows` is advisory, since an exact row count
 * needs the full parse we are refusing to do.
 *
 * Known limit: the trailing partial record is dropped at the last newline, which
 * lands inside the field if that newline is inside a quoted value. That corrupts
 * at most the final row of the sample. It is the same trade previewCsvHead
 * already makes, and it is why the sample is taken from the head only — the
 * header sits at offset 0, so no other boundary has to be repaired.
 *
 * A head sample is also a BIASED sample. CSVs are commonly sorted by date,
 * region or id, in which case the first N rows under-represent the real value
 * range and any hierarchy built from them covers less than it appears to.
 * Fixing that needs a strided sample, which reintroduces the quoted-newline
 * boundary problem at every slice.
 */
export async function buildCsvScanSample(
	file: File,
	maxBytes: number,
	maxRows: number,
	probeBytes: number
): Promise<CsvScanSample> {
	if (file.size <= maxBytes) {
		return { file, sampled: false, sampledRows: null, estimatedTotalRows: null };
	}

	// Bytes per row, measured against the probe's BYTE length rather than the
	// decoded string length — the two differ for any non-ASCII data, and only
	// the byte figure can be compared against maxBytes.
	const probeSize = Math.min(probeBytes, file.size);
	const probeRows = countDataRows(await readHeadText(file, probeSize));
	const bytesPerRow = probeRows > 0 ? probeSize / probeRows : 0;

	const bytesForMaxRows =
		bytesPerRow > 0 ? Math.ceil(bytesPerRow * (maxRows + 1)) : maxBytes;
	const sliceBytes = Math.min(maxBytes, Math.max(bytesForMaxRows, probeSize));

	const text = await readHeadText(file, sliceBytes);
	// The slice lands mid-record; drop the partial final line.
	const lastNewline = text.lastIndexOf("\n");
	const safeText = lastNewline > 0 ? text.slice(0, lastNewline) : text;

	return {
		file: new File([safeText], file.name, { type: "text/csv" }),
		sampled: true,
		sampledRows: countDataRows(safeText),
		estimatedTotalRows: bytesPerRow > 0 ? Math.round(file.size / bytesPerRow) : null,
	};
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

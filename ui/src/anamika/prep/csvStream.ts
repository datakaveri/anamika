/**
 * Streaming RFC 4180 reader and row-boundary splitter.
 *
 * Why a real parser: the contract cuts parts at ROW boundaries and counts rows
 * (counting and DP's per-row budget both depend on every row living in exactly
 * one part). A quoted field may contain a newline, so splitting at raw "\n"
 * would cut a row in half and silently change the row count.
 *
 * Why streaming: a 500 MB table must never be in memory at once. The parser is
 * fed decoded text chunks from Blob.stream(); only the current part's rows are
 * held.
 */

const CANDIDATE_DELIMS = [",", ";", "\t", "|"];

/** Pick the delimiter from the first record (outside quotes). Falls back to comma. */
export function detectDelimiter(sample: string): string {
	let inQ = false;
	const counts: Record<string, number> = {};
	for (let i = 0; i < sample.length; i++) {
		const c = sample[i];
		if (c === '"') inQ = !inQ;
		else if (!inQ && (c === "\n" || c === "\r")) break;
		else if (!inQ && CANDIDATE_DELIMS.includes(c)) counts[c] = (counts[c] ?? 0) + 1;
	}
	let best = ",";
	let n = 0;
	for (const d of CANDIDATE_DELIMS) {
		if ((counts[d] ?? 0) > n) {
			best = d;
			n = counts[d];
		}
	}
	return best;
}

export class CsvParser {
	private field = "";
	private row: string[] = [];
	private inQuotes = false;
	private quotePending = false; // saw a '"' inside quotes at the end of a chunk
	private skipLF = false; // previous chunk ended with \r
	private fieldWasQuoted = false;
	private readonly special: RegExp;

	constructor(private readonly delim: string, private readonly emit: (row: string[]) => void) {
		const d = delim.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
		this.special = new RegExp(`["\\r\\n]|${d}`, "g");
	}

	private endField() {
		this.row.push(this.field);
		this.field = "";
		this.fieldWasQuoted = false;
	}

	private endRow() {
		const blank = this.row.length === 0 && this.field === "" && !this.fieldWasQuoted;
		if (!blank) {
			this.endField();
			this.emit(this.row);
		}
		this.row = [];
		this.field = "";
		this.fieldWasQuoted = false;
	}

	push(text: string): void {
		let i = 0;
		const n = text.length;
		if (this.skipLF && n > 0) {
			if (text[0] === "\n") i = 1;
			this.skipLF = false;
		}
		while (i < n) {
			if (this.quotePending) {
				this.quotePending = false;
				if (text[i] === '"') {
					this.field += '"';
					i++;
					continue;
				}
				this.inQuotes = false; // that quote closed the field; reprocess text[i] unquoted
			}
			if (this.inQuotes) {
				const q = text.indexOf('"', i);
				if (q < 0) {
					this.field += text.slice(i);
					return;
				}
				this.field += text.slice(i, q);
				if (q + 1 >= n) {
					this.quotePending = true;
					return;
				}
				if (text[q + 1] === '"') {
					this.field += '"';
					i = q + 2;
				} else {
					this.inQuotes = false;
					i = q + 1;
				}
				continue;
			}
			this.special.lastIndex = i;
			const m = this.special.exec(text);
			if (!m) {
				this.field += text.slice(i);
				return;
			}
			this.field += text.slice(i, m.index);
			const c = m[0];
			i = m.index + 1;
			if (c === '"') {
				if (this.field === "" && !this.fieldWasQuoted) {
					this.inQuotes = true;
					this.fieldWasQuoted = true;
				} else {
					this.field += '"'; // a stray quote inside an unquoted field is literal
				}
			} else if (c === this.delim) {
				this.endField();
			} else {
				this.endRow();
				if (c === "\r") {
					if (i < n) {
						if (text[i] === "\n") i++;
					} else this.skipLF = true;
				}
			}
		}
	}

	end(): void {
		if (this.quotePending) {
			this.quotePending = false;
			this.inQuotes = false;
		}
		if (this.inQuotes) throw new Error("CSV ends inside a quoted field (unbalanced quote).");
		if (this.row.length > 0 || this.field !== "" || this.fieldWasQuoted) this.endRow();
	}
}

/**
 * Pull-based reader: yields the records found in each stream chunk. Pull-based on
 * purpose, so a consumer that is slow (hashing, sealing, uploading a part) simply
 * does not read the next chunk and memory stays bounded to one chunk plus one part.
 */
export async function* recordBatches(
	blob: Blob,
	delimiter?: string
): AsyncGenerator<{ rows: string[][]; delimiter: string }> {
	const reader = blob.stream().getReader();
	const dec = new TextDecoder("utf-8", { fatal: false, ignoreBOM: false });
	let batch: string[][] = [];
	let parser: CsvParser | null = null;
	let delim = delimiter ?? ",";
	for (;;) {
		const { done, value } = await reader.read();
		let text = done ? dec.decode() : dec.decode(value, { stream: true });
		if (!parser && text.length) {
			if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
			if (!delimiter) delim = detectDelimiter(text.slice(0, 65536));
			parser = new CsvParser(delim, (r) => void batch.push(r));
		}
		if (parser && text.length) parser.push(text);
		if (done) parser?.end();
		if (batch.length) {
			const rows = batch;
			batch = [];
			yield { rows, delimiter: delim };
		}
		if (done) return;
	}
}

/** RFC 4180 quoting; always comma-separated and LF-terminated, as the contract's parts are. */
export function serializeRow(row: string[]): string {
	let out = "";
	for (let i = 0; i < row.length; i++) {
		const f = row[i];
		if (i) out += ",";
		out += /[",\r\n]/.test(f) || f.startsWith(" ") || f.endsWith(" ") ? `"${f.replace(/"/g, '""')}"` : f;
	}
	return out + "\n";
}

export function utf8Length(s: string): number {
	let n = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (c < 0x80) n += 1;
		else if (c < 0x800) n += 2;
		else if (c >= 0xd800 && c <= 0xdbff) {
			n += 4;
			i++;
		} else n += 3;
	}
	return n;
}

export interface TableScan {
	header: string[];
	rows: number; // data rows, header excluded
	bytes: number; // serialized size of the data rows
	delimiter: string;
}

export async function scanTable(blob: Blob): Promise<TableScan> {
	let header: string[] | null = null;
	let rows = 0;
	let bytes = 0;
	let delimiter = ",";
	for await (const b of recordBatches(blob)) {
		delimiter = b.delimiter;
		for (const r of b.rows) {
			if (!header) header = r;
			else {
				rows++;
				bytes += utf8Length(serializeRow(r));
			}
		}
	}
	if (!header) throw new Error("The table is empty: no header row found.");
	return { header, rows, bytes, delimiter };
}

export const MIB = 1024 * 1024;
export const TARGET_PART_MAX = 64 * MIB;
export const MIN_PARTS = 8;

export interface SplitLimits {
	/** Cut when a part reaches this many bytes. */
	targetBytes: number;
	/** Cut when a part reaches this many rows. */
	maxRows: number;
}

/**
 * Part size policy. The contract wants 32-64 MB parts, but the Spark/Ray planner
 * also wants at least min(8, rows) parts so work can fan out; for a small table
 * the second rule wins, so tiny files still become several small parts.
 */
export function limitsFor(scan: TableScan): SplitLimits {
	const minParts = Math.max(1, Math.min(MIN_PARTS, scan.rows));
	return {
		targetBytes: Math.max(1, Math.min(TARGET_PART_MAX, Math.ceil(scan.bytes / minParts))),
		maxRows: Math.max(1, Math.ceil(scan.rows / minParts)),
	};
}

export interface RowPartData {
	rows: number;
	bytes: Uint8Array;
}

/** Yields CSV parts (no header) cut at row boundaries. Holds one part's text at a time. */
export async function* splitTable(
	blob: Blob,
	scan: TableScan,
	limits: SplitLimits = limitsFor(scan)
): AsyncGenerator<RowPartData> {
	const enc = new TextEncoder();
	let buf: string[] = [];
	let bufBytes = 0;
	let emitted = 0;
	let seenHeader = false;
	for await (const batch of recordBatches(blob, scan.delimiter)) {
		for (const r of batch.rows) {
			if (!seenHeader) {
				seenHeader = true;
				continue;
			}
			const s = serializeRow(r);
			buf.push(s);
			bufBytes += utf8Length(s);
			if (bufBytes >= limits.targetBytes || buf.length >= limits.maxRows) {
				const part = { rows: buf.length, bytes: enc.encode(buf.join("")) };
				buf = [];
				bufBytes = 0;
				emitted++;
				yield part;
			}
		}
	}
	if (buf.length) {
		emitted++;
		yield { rows: buf.length, bytes: enc.encode(buf.join("")) };
	}
	if (emitted === 0) yield { rows: 0, bytes: new Uint8Array(0) }; // the schema needs >= 1 part per table
}

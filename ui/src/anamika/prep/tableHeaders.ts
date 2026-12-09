/**
 * Table names and headers of a folder of CSV/Excel files, read before the run.
 *
 * The key picker needs them early: in a multi-table bundle a key is named
 * `<table>/<column>`, and the wizard store only holds sheet headers for a single
 * picked workbook, not for a folder. Names come from the same code the upload
 * uses (tabularRows), so they match the manifest's table names exactly. Only the
 * first megabyte of each table is read: enough for a header.
 */
import { recordBatches } from "./csvStream";
import { tabularRows } from "./prepareInputs";

export async function folderTableHeaders(entries: { path: string; file: Blob }[]): Promise<{ name: string; header: string[] }[]> {
	const input = await tabularRows(entries.map((e) => ({ name: e.path, blob: e.file })));
	if (input.kind !== "rows") return [];
	const out: { name: string; header: string[] }[] = [];
	for (const t of input.tables) {
		let header: string[] = [];
		for await (const b of recordBatches(t.blob.slice(0, 1024 * 1024))) { header = b.rows[0] ?? []; break; }
		out.push({ name: t.name, header });
	}
	return out;
}

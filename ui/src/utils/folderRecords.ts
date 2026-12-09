/**
 * What a tabular folder amounts to as ONE dataset.
 *
 * A CSV / JSON folder is anonymised jointly — the enclave loads every file into
 * one table and runs k-anonymity once over all of it (docs/folder-upload.md).
 * So the configuration has to cover the columns of the whole folder, not just
 * the sample's: a field that only some records carry (an optional key in a
 * one-patient-per-file JSON folder) would otherwise reach the enclave with no
 * technique assigned. And the number that k is measured against is the folder's
 * record count, which the user should see before choosing k.
 *
 * Only heads are read — the same slice discipline as a single-file preview.
 */

import { previewCsvHead, previewJsonHead } from "@/utils/headPreview";
import type { FolderSelection } from "@/utils/folderBundle";

export interface FolderRecordSummary {
	/** Union across files, in first-seen order — files are visited in archive order. */
	columns: string[];
	/** Columns missing from at least one file. */
	partialColumns: string[];
	/** Sum over files; null if any file could not be estimated. */
	estimatedRows: number | null;
	/** True when every file was small enough to be counted rather than estimated. */
	exact: boolean;
}

/** Enough to hold a CSV header or a one-record JSON file whole. */
const HEAD_BYTES = 64 * 1024;

export async function summariseFolderRecords(
	selection: FolderSelection,
	headBytes = HEAD_BYTES
): Promise<FolderRecordSummary> {
	const perFile: { columns: string[]; rows: number | null; exact: boolean }[] = new Array(
		selection.entries.length
	);

	const read = async (index: number) => {
		const { file, path } = selection.entries[index];
		try {
			const head =
				selection.format === "csv"
					? await previewCsvHead(file, headBytes, 1)
					: await previewJsonHead(file, headBytes, 50, { objectIsRecord: true });
			perFile[index] = {
				columns: head.columns,
				rows: head.estimatedRowCount,
				exact: file.size <= headBytes,
			};
		} catch (e) {
			throw new Error(
				`${path}: ${e instanceof Error ? e.message : "could not be read."} Every file in the ` +
					`folder is anonymised as part of one dataset, so each one has to be readable.`
			);
		}
	};

	// Bounded fan-out, as in collectFolder: a folder can hold thousands of files.
	for (let i = 0; i < selection.entries.length; i += 32) {
		await Promise.all(
			selection.entries.slice(i, i + 32).map((_, k) => read(i + k))
		);
	}

	const columns: string[] = [];
	const seen = new Set<string>();
	const presentIn = new Map<string, number>();
	for (const f of perFile) {
		for (const c of f.columns) {
			if (!seen.has(c)) {
				seen.add(c);
				columns.push(c);
			}
			presentIn.set(c, (presentIn.get(c) ?? 0) + 1);
		}
	}

	const rows = perFile.map((f) => f.rows);
	return {
		columns,
		partialColumns: columns.filter((c) => presentIn.get(c)! < perFile.length),
		estimatedRows: rows.some((r) => r === null)
			? null
			: rows.reduce<number>((n, r) => n + (r as number), 0),
		exact: perFile.every((f) => f.exact),
	};
}

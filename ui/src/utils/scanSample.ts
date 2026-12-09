import Papa from "papaparse";
import * as XLSX from "xlsx";
import { previewJsonHead } from "@/utils/headPreview";
import type { LocalDatasetFormat } from "@/store/localDataset/localDatasetSlice";

/**
 * Convert a JSON or Excel dataset into a CSV File, so it can go through the
 * same CSV-only /privacy/scan pipeline as a native CSV upload — no enclave
 * change needed. CSV, DICOM-derived, and any other/unknown format pass
 * through untouched (DICOM already arrives as a CSV via buildTagsCsvFile).
 *
 * JSON is read from a head slice and capped to `maxRows` objects via
 * previewJsonHead — the same row budget the scan applies to CSV anyway, so
 * this never parses more of the file than the scan would keep regardless.
 *
 * Excel has no useful head slice — an .xlsx is a zip container — so the whole
 * file is parsed with SheetJS, same tradeoff the existing Excel preview path
 * already makes elsewhere in the app. Only the first sheet is sent; row/byte
 * capping still happens downstream in buildCsvScanSample.
 */
export async function toCsvFile(
	file: File,
	format: LocalDatasetFormat | undefined,
	previewBytes: number,
	maxRows: number,
	/** A folder's sample: a top-level JSON object is one record (see previewJsonHead). */
	jsonObjectIsRecord = false
): Promise<File> {
	if (format === "json") {
		const { rows } = await previewJsonHead(file, previewBytes, maxRows, {
			objectIsRecord: jsonObjectIsRecord,
		});
		const csv = Papa.unparse(rows, { newline: "\n" });
		return new File([csv], file.name.replace(/\.json$/i, ".csv"), { type: "text/csv" });
	}

	if (format === "excel") {
		const buf = await file.arrayBuffer();
		const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
		const sheet = wb.Sheets[wb.SheetNames[0]];
		const csv = XLSX.utils.sheet_to_csv(sheet);
		return new File([csv], file.name.replace(/\.xlsx?$/i, ".csv"), { type: "text/csv" });
	}

	return file;
}

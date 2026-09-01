import Papa from "papaparse";
import { isSelectableTag } from "@/types/dicomTypes";

/**
 * Turn a DICOM tag row into something the privacy scan service can read.
 *
 * The assistant analyses a dataset by its column names and the values under
 * them. A DICOM file is already exactly that — `dicomToRow` produces
 * `{ PatientName: "DOE^JANE", PatientID: "MRN0042", … }` — it just is not
 * shaped like a file. So we hand it over as a one-row CSV: header line of tag
 * keywords, one line of their values.
 *
 * That is a real constraint, not a trick to dodge one: `/privacy/scan` takes a
 * multipart file or a dataset URL and has no DICOM route, and a DICOM file
 * genuinely holds one set of tag values, so there is no second row to send even
 * if the endpoint wanted one. The evidence an LLM needs here is mostly in the
 * names anyway — `PatientName` and `AccessionNumber` are identifying whatever
 * their values are — and the one value each disambiguates the cases where the
 * name lies, which is the same job it does for a CSV column.
 *
 * The pixel sample and byte count are excluded: they are not tags, no technique
 * applies to them, and a few kilobytes of pixel values would dominate the
 * prompt for no benefit.
 *
 * A structured `{ tags: [...] }` payload would be better than a synthesised CSV
 * — see docs/dicom-deidentify-config-contract.md — but it needs a service change
 * this cannot assume.
 */
export function buildTagsCsv(tagRow: Record<string, unknown>): string {
	const entries = Object.entries(tagRow).filter(([keyword]) => isSelectableTag(keyword));
	const fields = entries.map(([keyword]) => keyword);
	// Papa.unparse, not manual joining: DICOM values carry commas and carets by
	// convention ("DOE^JANE^A", "123 Main St, Springfield") and a hand-rolled
	// join would silently shift every column after the first address.
	return Papa.unparse(
		{
			fields,
			data: [entries.map(([, value]) => (value == null ? "" : String(value)))],
		},
		// Papa defaults to CRLF. Both are valid CSV, but pinning it keeps the bytes
		// we hand the scan service identical across platforms.
		{ newline: "\n" }
	);
}

/** The same CSV as a File, ready for the multipart scan endpoint. */
export function buildTagsCsvFile(
	tagRow: Record<string, unknown>,
	datasetName: string
): File {
	const csv = buildTagsCsv(tagRow);
	const safeName = (datasetName || "dicom").replace(/\.dcm$/i, "");
	return new File([csv], `${safeName}-tags.csv`, { type: "text/csv" });
}

/** Tag keywords that will be sent, for the "what gets shared" list in the UI. */
export function sendableTags(tagRow: Record<string, unknown>): string[] {
	return Object.keys(tagRow).filter(isSelectableTag);
}

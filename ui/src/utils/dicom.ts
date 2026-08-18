import dicomParser from "dicom-parser";

// Common DICOM tags shown in previews — keyword → (group,element) hex tag.
// Mirrors the PHI policy tags handled by the DICOM de-identification service,
// plus basic imaging attributes for context.
export const DICOM_TAGS: Record<string, string> = {
	PatientName: "x00100010",
	PatientID: "x00100020",
	PatientBirthDate: "x00100030",
	PatientSex: "x00100040",
	PatientAge: "x00101010",
	PatientAddress: "x00101040",
	PatientTelephoneNumbers: "x00102154",
	PatientWeight: "x00101030",
	OtherPatientNames: "x00101001",
	EthnicGroup: "x00102160",
	InstitutionName: "x00080080",
	InstitutionAddress: "x00080081",
	ReferringPhysicianName: "x00080090",
	PerformingPhysicianName: "x00081050",
	OperatorsName: "x00081070",
	AccessionNumber: "x00080050",
	StudyDate: "x00080020",
	SeriesDate: "x00080021",
	AcquisitionDate: "x00080022",
	StudyDescription: "x00081030",
	SeriesDescription: "x0008103e",
	Modality: "x00080060",
	Manufacturer: "x00080070",
	BodyPartExamined: "x00180015",
	StudyInstanceUID: "x0020000d",
	SeriesInstanceUID: "x0020000e",
	SOPInstanceUID: "x00080018",
	Rows: "x00280010",
	Columns: "x00280011",
	BitsAllocated: "x00280100",
};

// PHI tags a de-identification pass is expected to blank/remove. Used to
// highlight what changed between the input and the anonymised output.
export const PHI_TAG_KEYWORDS: string[] = [
	"PatientName",
	"PatientID",
	"PatientBirthDate",
	"PatientSex",
	"PatientAge",
	"PatientAddress",
	"PatientTelephoneNumbers",
	"PatientWeight",
	"OtherPatientNames",
	"EthnicGroup",
	"InstitutionName",
	"InstitutionAddress",
	"ReferringPhysicianName",
	"PerformingPhysicianName",
	"OperatorsName",
	"AccessionNumber",
];

const PIXEL_DATA_TAG = "x7fe00010";
const PIXEL_SAMPLE_COUNT = 12;

/** Parse a raw DICOM byte buffer into a dicom-parser DataSet. Throws on invalid input. */
export function parseDicomBuffer(buffer: ArrayBuffer): dicomParser.DataSet {
	return dicomParser.parseDicom(new Uint8Array(buffer));
}

/**
 * Parse a DICOM DataSet into a single preview row: tag keyword → value, plus a
 * JSON sample of the raw pixel data so the user can see what the image carries.
 */
export function dicomToRow(
	dataSet: dicomParser.DataSet
): Record<string, unknown> {
	const row: Record<string, unknown> = {};

	// Pixel fields go first so they're visible in the preview grid without
	// scrolling past ~30 tag columns
	const pixelElement = dataSet.elements[PIXEL_DATA_TAG];
	if (pixelElement) {
		const bitsAllocated = dataSet.uint16(DICOM_TAGS.BitsAllocated) ?? 16;
		const bytesPerPx = bitsAllocated === 16 ? 2 : 1;
		const pxCount = Math.floor(pixelElement.length / bytesPerPx);
		// Sample from the image centre — the corner pixels of medical images are
		// usually background (all zeros) and make the preview look broken
		const startPx = Math.max(
			0,
			Math.floor(pxCount / 2) - Math.floor(PIXEL_SAMPLE_COUNT / 2)
		);
		const n = Math.min(PIXEL_SAMPLE_COUNT, pxCount - startPx);
		const byteStart = pixelElement.dataOffset + startPx * bytesPerPx;
		// slice() copies into a fresh buffer so the typed-array view is always aligned
		const bytes = dataSet.byteArray.slice(byteStart, byteStart + n * bytesPerPx);
		const sample =
			bitsAllocated === 16
				? Array.from(new Uint16Array(bytes.buffer, 0, n))
				: Array.from(bytes.subarray(0, n));
		row.PixelDataSample = JSON.stringify(sample);
		row.PixelDataBytes = pixelElement.length;
	}

	Object.entries(DICOM_TAGS).forEach(([keyword, tag]) => {
		if (!dataSet.elements[tag]) return;
		if (keyword === "Rows" || keyword === "Columns" || keyword === "BitsAllocated") {
			const v = dataSet.uint16(tag);
			if (v !== undefined) row[keyword] = v;
			return;
		}
		const v = dataSet.string(tag);
		if (v !== undefined && v !== "") row[keyword] = v;
	});

	return row;
}

// Uncompressed transfer syntaxes we can render directly (implicit/explicit little endian)
const RENDERABLE_TRANSFER_SYNTAXES = [
	"1.2.840.10008.1.2",
	"1.2.840.10008.1.2.1",
];

/**
 * Render the DICOM pixel data to a PNG data URL — same approach as the Python
 * preview scripts: rescale (slope/intercept), apply window centre/width, map to
 * 0-255 grayscale. Returns null for compressed or unsupported encodings.
 */
export function renderDicomImage(dataSet: dicomParser.DataSet): string | null {
	const pixelElement = dataSet.elements[PIXEL_DATA_TAG];
	if (!pixelElement) return null;

	const transferSyntax = (dataSet.string("x00020010") ?? "1.2.840.10008.1.2.1").trim();
	if (!RENDERABLE_TRANSFER_SYNTAXES.includes(transferSyntax)) return null;

	const rows = dataSet.uint16("x00280010");
	const cols = dataSet.uint16("x00280011");
	if (!rows || !cols) return null;

	const bits = dataSet.uint16("x00280100") ?? 16;
	const samplesPerPixel = dataSet.uint16("x00280002") ?? 1;
	const photometric = (dataSet.string("x00280004") ?? "MONOCHROME2").trim();
	const signed = (dataSet.uint16("x00280103") ?? 0) === 1;
	const slope = parseFloat(dataSet.string("x00281053") ?? "1") || 1;
	const intercept = parseFloat(dataSet.string("x00281052") ?? "0") || 0;

	const nPx = rows * cols;
	const canvas = document.createElement("canvas");
	canvas.width = cols;
	canvas.height = rows;
	const ctx = canvas.getContext("2d");
	if (!ctx) return null;
	const imgData = ctx.createImageData(cols, rows);

	// Interleaved RGB (e.g. colour fundus photos)
	if (samplesPerPixel === 3 && bits === 8) {
		if (pixelElement.length < nPx * 3) return null;
		const bytes = dataSet.byteArray.slice(
			pixelElement.dataOffset,
			pixelElement.dataOffset + nPx * 3
		);
		for (let i = 0; i < nPx; i++) {
			imgData.data[i * 4] = bytes[i * 3];
			imgData.data[i * 4 + 1] = bytes[i * 3 + 1];
			imgData.data[i * 4 + 2] = bytes[i * 3 + 2];
			imgData.data[i * 4 + 3] = 255;
		}
		ctx.putImageData(imgData, 0, 0);
		return canvas.toDataURL("image/png");
	}

	// Grayscale (CT / MR / X-ray / OP)
	let values: Float32Array;
	if (bits === 16) {
		if (pixelElement.length < nPx * 2) return null;
		const bytes = dataSet.byteArray.slice(
			pixelElement.dataOffset,
			pixelElement.dataOffset + nPx * 2
		);
		const arr = signed
			? new Int16Array(bytes.buffer, 0, nPx)
			: new Uint16Array(bytes.buffer, 0, nPx);
		values = Float32Array.from(arr, (v) => v * slope + intercept);
	} else {
		if (pixelElement.length < nPx) return null;
		const bytes = dataSet.byteArray.slice(
			pixelElement.dataOffset,
			pixelElement.dataOffset + nPx
		);
		values = Float32Array.from(bytes, (v) => v * slope + intercept);
	}

	// Window from tags, else auto from min/max
	let wc = parseFloat((dataSet.string("x00281050") ?? "").split("\\")[0]);
	let ww = parseFloat((dataSet.string("x00281051") ?? "").split("\\")[0]);
	if (isNaN(wc) || isNaN(ww) || ww <= 0) {
		let min = Infinity,
			max = -Infinity;
		for (let i = 0; i < values.length; i++) {
			if (values[i] < min) min = values[i];
			if (values[i] > max) max = values[i];
		}
		wc = (min + max) / 2;
		ww = Math.max(1, max - min);
	}
	const low = wc - ww / 2;
	const range = ww;
	const invert = photometric === "MONOCHROME1";

	for (let i = 0; i < nPx; i++) {
		let g = Math.round(((values[i] - low) / range) * 255);
		g = g < 0 ? 0 : g > 255 ? 255 : g;
		if (invert) g = 255 - g;
		imgData.data[i * 4] = g;
		imgData.data[i * 4 + 1] = g;
		imgData.data[i * 4 + 2] = g;
		imgData.data[i * 4 + 3] = 255;
	}
	ctx.putImageData(imgData, 0, 0);
	return canvas.toDataURL("image/png");
}

export interface DicomParseResult {
	/** Tag keyword → value (plus PixelDataSample / PixelDataBytes). */
	row: Record<string, unknown>;
	/** PNG data URL of the rendered image, or null if not renderable. */
	imageUrl: string | null;
}

/** Convenience: parse a buffer and return both the tag row and the rendered image. */
export function readDicom(buffer: ArrayBuffer): DicomParseResult {
	const dataSet = parseDicomBuffer(buffer);
	return { row: dicomToRow(dataSet), imageUrl: renderDicomImage(dataSet) };
}

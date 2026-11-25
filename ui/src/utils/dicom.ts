import dicomParser from "dicom-parser";
import { Decoder as JpegLosslessDecoder } from "jpeg-lossless-decoder-js";
import { BASIC_PROFILE, type BasicProfileAction } from "./dicomStandard.generated";

/**
 * A tag a user can assign a technique to.
 *
 * `action` is what PS3.15 Annex E's Basic Application Level Confidentiality
 * Profile prescribes for it (X remove, Z blank, D dummy, U replace UID, and the
 * compound "X/Z"-style forms). Absent for the context tags below, which the
 * standard leaves alone.
 */
export interface ConfigurableTag {
	tag: string;
	keyword: string;
	vr: string;
	action?: BasicProfileAction;
}

/**
 * Not identifying, and what a downstream reader needs to know what the image
 * even is. Selectable — a user may have a reason to act on one — but never
 * seeded by a profile and never warned about.
 */
const CONTEXT_TAGS: Record<string, readonly [string, string]> = {
	"00080060": ["Modality", "CS"],
	"00080070": ["Manufacturer", "LO"],
	"00180015": ["BodyPartExamined", "CS"],
	"00280010": ["Rows", "US"],
	"00280011": ["Columns", "US"],
	"00280100": ["BitsAllocated", "US"],
};

/**
 * Every tag the UI offers for configuration, by tag (8 lower-case hex digits).
 *
 * This used to be 31 hand-picked tags, and the contract writes every unlisted tag
 * through unchanged (`default_action: "keep"`) — so an identifying tag nobody had
 * thought to list, such as AcquisitionDateTime repeating the StudyDate a profile
 * had just removed, left the enclave untouched and unwarned. The confidentiality
 * profile is the standard's own answer to "which tags identify someone", so it is
 * the list; regenerate it with scripts/generate_dicom_standard.py.
 *
 * Private tags (odd groups) are absent on purpose: they have no keyword, and the
 * enclave deletes every one of them unconditionally. File meta (group 0002) is
 * absent because it describes the encoding, not the patient.
 */
export const CONFIGURABLE_TAGS: Readonly<Record<string, ConfigurableTag>> = (() => {
	const table: Record<string, ConfigurableTag> = {};
	Object.entries(CONTEXT_TAGS).forEach(([tag, [keyword, vr]]) => {
		table[tag] = { tag, keyword, vr };
	});
	Object.entries(BASIC_PROFILE).forEach(([tag, [keyword, vr, action]]) => {
		// Annex E lists MediaStorageSOPInstanceUID, but file meta is the encoding's,
		// not the dataset's, and the enclave re-syncs it to SOPInstanceUID itself.
		if (tag.startsWith("0002")) return;
		table[tag] = { tag, keyword, vr, action };
	});
	return table;
})();

/** The same table by keyword — tag_actions and the form are keyed by keyword. */
export const CONFIGURABLE_TAGS_BY_KEYWORD: Readonly<Record<string, ConfigurableTag>> =
	Object.fromEntries(Object.values(CONFIGURABLE_TAGS).map((t) => [t.keyword, t]));

const PIXEL_DATA_TAG = "x7fe00010";
const PIXEL_SAMPLE_COUNT = 12;
const BINARY_VRS = new Set(["OB", "OD", "OF", "OL", "OV", "OW", "UN"]);
const NUMERIC_VRS: Record<string, { size: number; read: "uint16" | "int16" | "uint32" | "int32" | "float" | "double" }> = {
	US: { size: 2, read: "uint16" },
	SS: { size: 2, read: "int16" },
	UL: { size: 4, read: "uint32" },
	SL: { size: 4, read: "int32" },
	FL: { size: 4, read: "float" },
	FD: { size: 8, read: "double" },
};

/** Parse a raw DICOM byte buffer into a dicom-parser DataSet. Throws on invalid input. */
export function parseDicomBuffer(buffer: ArrayBuffer): dicomParser.DataSet {
	return dicomParser.parseDicom(new Uint8Array(buffer));
}

/** Bytes the pixel data actually occupies — encapsulated data has undefined length. */
function pixelDataBytes(pixelElement: dicomParser.Element): number {
	if (pixelElement.encapsulatedPixelData) {
		return (pixelElement.fragments ?? []).reduce((n, f) => n + f.length, 0);
	}
	return pixelElement.length;
}

/**
 * One element's value for display or for the tag row: a number for a single
 * numeric value, a string otherwise, undefined when there is nothing in it.
 *
 * Binary values are described rather than dumped: a few kilobytes of overlay
 * bits are not something a person reads, and nothing downstream needs them.
 */
function elementValue(
	dataSet: dicomParser.DataSet,
	key: string,
	vr: string | undefined
): string | number | undefined {
	const el = dataSet.elements[key];
	if (!el) return undefined;
	if (vr === "SQ" || el.items) {
		const n = el.items?.length ?? 0;
		return n ? `${n} item${n === 1 ? "" : "s"}` : undefined;
	}
	if (!el.length) return undefined;
	const numeric = vr ? NUMERIC_VRS[vr] : undefined;
	if (numeric) {
		const count = Math.floor(el.length / numeric.size);
		const values = Array.from({ length: count }, (_, i) => dataSet[numeric.read](key, i));
		return count === 1 ? values[0] : values.join("\\");
	}
	if ((vr && BINARY_VRS.has(vr)) || vr === "AT") return `<${el.length} bytes>`;
	if (!vr && !isPrintable(dataSet.byteArray, el.dataOffset, el.length)) {
		return `<${el.length} bytes>`;
	}
	const text = dataSet.string(key)?.replace(/\0/g, "").trim();
	return text ? text : undefined;
}

/** For an implicit-VR element the dictionary does not know: is it text? */
function isPrintable(bytes: Uint8Array, offset: number, length: number): boolean {
	if (length > 1024) return false;
	for (let i = offset; i < offset + length; i++) {
		const b = bytes[i];
		if (b !== 0 && (b < 0x20 || b > 0x7e) && b !== 0x0a && b !== 0x0d) return false;
	}
	return true;
}

/** Patient group first, then by tag — the order a person scanning for PHI wants. */
const byPatientThenTag = (a: string, b: string) => {
	const pa = a.startsWith("0010") ? 0 : 1;
	const pb = b.startsWith("0010") ? 0 : 1;
	return pa - pb || a.localeCompare(b);
};

/**
 * Parse a DICOM DataSet into a single row: tag keyword → value, for every
 * configurable tag the file carries with a value, plus a pixel summary.
 *
 * The row's keys become `datasetColumns`, i.e. the tags the technique panels
 * offer, the tags a profile seeds and the tags the unassigned-identifying-tag
 * warning checks. So what this emits is a statement of what the user can act
 * on — see CONFIGURABLE_TAGS. An empty tag is left out: there is nothing in it
 * to leak, and the column would only be noise.
 *
 * Top level only. A tag inside a sequence is matched by keyword wherever it
 * appears (the enclave recurses), so configuring the top-level keyword covers
 * it, and the sequence itself can be removed whole.
 */
export function dicomToRow(dataSet: dicomParser.DataSet): Record<string, unknown> {
	const row: Record<string, unknown> = {};

	// Pixel fields go first so they're visible in the preview grid without
	// scrolling past dozens of tag columns
	const pixelElement = dataSet.elements[PIXEL_DATA_TAG];
	if (pixelElement) {
		// A sample of compressed pixel data is a slice of the JPEG bitstream, which
		// looks exactly like pixel values and is not. Only sample stored pixels.
		if (!pixelElement.encapsulatedPixelData) {
			const bitsAllocated = dataSet.uint16("x00280100") ?? 16;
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
		}
		row.PixelDataBytes = pixelDataBytes(pixelElement);
	}

	Object.keys(dataSet.elements)
		.map((key) => key.slice(1))
		.filter((tag) => CONFIGURABLE_TAGS[tag])
		.sort(byPatientThenTag)
		.forEach((tag) => {
			const { keyword, vr } = CONFIGURABLE_TAGS[tag];
			const key = `x${tag}`;
			const value = elementValue(dataSet, key, dataSet.elements[key].vr ?? vr);
			if (value !== undefined) row[keyword] = value;
		});

	return row;
}

// ── Every tag, for the read-only viewer ──────────────────────────────────────

/** VR and keyword for a tag, from the data dictionary. */
export type TagLookup = (tag: string) => { vr: string; keyword: string } | undefined;

/** One element of a file, flattened for display. Nested items have depth > 0. */
export interface DicomTagEntry {
	/** 8 lower-case hex digits; "" for a sequence item header. */
	tag: string;
	keyword?: string;
	vr?: string;
	/** Display value; never the raw bytes of a binary element. */
	value: string;
	depth: number;
	isPrivate: boolean;
}

/**
 * Every element in the file, file meta and private tags included, sequence
 * items expanded beneath their sequence.
 *
 * This is what the file actually carries, which the configurable row is not:
 * the row is filtered to tags a technique can act on, and that filter is exactly
 * how identifying tags went unseen before. Display only — nothing here is sent
 * anywhere or becomes configurable.
 */
export function listAllTags(dataSet: dicomParser.DataSet, lookup?: TagLookup): DicomTagEntry[] {
	const out: DicomTagEntry[] = [];
	const walk = (ds: dicomParser.DataSet, depth: number) => {
		Object.keys(ds.elements)
			.sort()
			.forEach((key) => {
				const tag = key.slice(1);
				const el = ds.elements[key];
				const known =
					lookup?.(tag) ??
					(CONFIGURABLE_TAGS[tag] && {
						vr: CONFIGURABLE_TAGS[tag].vr,
						keyword: CONFIGURABLE_TAGS[tag].keyword,
					}) ??
					// (gggg,0000) group lengths are retired, so the dictionary omits
					// them, but older writers still emit one per group.
					(tag.endsWith("0000") ? { vr: "UL", keyword: "GroupLength" } : undefined);
				const vr = el.vr ?? (el.items ? "SQ" : known?.vr);
				const isPrivate = parseInt(tag.slice(0, 4), 16) % 2 === 1;
				let value: string;
				if (key === PIXEL_DATA_TAG) {
					value = el.encapsulatedPixelData
						? `<compressed, ${el.fragments?.length ?? 0} fragment${el.fragments?.length === 1 ? "" : "s"}, ${pixelDataBytes(el)} bytes>`
						: `<${el.length} bytes>`;
				} else {
					const v = elementValue(ds, key, vr);
					value = v === undefined ? "" : String(v);
				}
				out.push({ tag, keyword: known?.keyword, vr, value, depth, isPrivate });
				el.items?.forEach((item, i) => {
					out.push({ tag: "", value: `Item ${i + 1}`, depth: depth + 1, isPrivate });
					if (item.dataSet) walk(item.dataSet, depth + 2);
				});
			});
	};
	walk(dataSet, 0);
	return out;
}

// ── Transfer syntax ──────────────────────────────────────────────────────────

export type PixelCompression = "none" | "lossless" | "lossy" | "unknown";

/** Name and compression of the transfer syntaxes a PACS export plausibly uses. */
const TRANSFER_SYNTAXES: Record<string, [string, PixelCompression]> = {
	"1.2.840.10008.1.2": ["Implicit VR Little Endian", "none"],
	"1.2.840.10008.1.2.1": ["Explicit VR Little Endian", "none"],
	"1.2.840.10008.1.2.1.99": ["Deflated Explicit VR Little Endian", "lossless"],
	"1.2.840.10008.1.2.2": ["Explicit VR Big Endian", "none"],
	"1.2.840.10008.1.2.4.50": ["JPEG Baseline", "lossy"],
	"1.2.840.10008.1.2.4.51": ["JPEG Extended", "lossy"],
	"1.2.840.10008.1.2.4.57": ["JPEG Lossless (Process 14)", "lossless"],
	"1.2.840.10008.1.2.4.70": ["JPEG Lossless SV1", "lossless"],
	"1.2.840.10008.1.2.4.80": ["JPEG-LS Lossless", "lossless"],
	"1.2.840.10008.1.2.4.81": ["JPEG-LS Near-Lossless", "lossy"],
	"1.2.840.10008.1.2.4.90": ["JPEG 2000 Lossless", "lossless"],
	"1.2.840.10008.1.2.4.91": ["JPEG 2000", "lossy"],
	"1.2.840.10008.1.2.4.201": ["HTJ2K Lossless", "lossless"],
	"1.2.840.10008.1.2.4.202": ["HTJ2K Lossless RPCL", "lossless"],
	"1.2.840.10008.1.2.4.203": ["HTJ2K", "lossy"],
	"1.2.840.10008.1.2.5": ["RLE Lossless", "lossless"],
};

export interface PixelEncoding {
	transferSyntax: string;
	name: string;
	compression: PixelCompression;
	/** (0028,2110) "01": lossy-compressed at some point, whatever it is now. */
	everLossy: boolean;
}

/**
 * How this file's pixels are stored, from Transfer Syntax UID (0002,0010).
 *
 * Lossy Image Compression (0028,2110) is reported separately because it means
 * something else: that the image was lossy-compressed at some point in its
 * history. A file decompressed to raw pixels can still carry "01".
 */
export function describePixelEncoding(dataSet: dicomParser.DataSet): PixelEncoding {
	const transferSyntax = transferSyntaxOf(dataSet);
	const [name, compression] = TRANSFER_SYNTAXES[transferSyntax] ?? [transferSyntax, "unknown"];
	const everLossy = dataSet.string("x00282110")?.trim() === "01";
	return { transferSyntax, name, compression, everLossy };
}

/**
 * Transfer syntaxes whose pixels we can read, by how they are stored.
 *
 * A transfer syntax says how the pixel data inside a DICOM file is encoded, not
 * whether the file is DICOM. PACS exports are commonly JPEG Lossless (.4.70):
 * every image in the Panchkula X-ray set is. Not handled yet, so these still show
 * the "unavailable" placeholder: JPEG baseline/extended (.4.50/.4.51), JPEG-LS
 * (.4.80/.4.81), JPEG 2000 (.4.90/.4.91), RLE (.5), deflate (.1.99) and big
 * endian (.2.2).
 */
const UNCOMPRESSED_TRANSFER_SYNTAXES = [
	"1.2.840.10008.1.2", // Implicit VR Little Endian
	"1.2.840.10008.1.2.1", // Explicit VR Little Endian
];
const JPEG_LOSSLESS_TRANSFER_SYNTAXES = [
	"1.2.840.10008.1.2.4.57", // JPEG Lossless, Non-Hierarchical (Process 14)
	"1.2.840.10008.1.2.4.70", // JPEG Lossless, Process 14, First-Order Prediction (SV1)
];

/** Stored sample values of one frame, in file order (RGB interleaved). */
export type FrameValues = Uint8Array | Uint16Array | Int16Array;

/** The transfer syntax UID, defaulting the way a meta-less file is read. */
export function transferSyntaxOf(dataSet: dicomParser.DataSet): string {
	return (dataSet.string("x00020010") ?? "1.2.840.10008.1.2.1").replace(/\0/g, "").trim();
}

/** The compressed bitstream of frame 0 of encapsulated pixel data. */
function encapsulatedFirstFrame(
	dataSet: dicomParser.DataSet,
	pixelElement: dicomParser.Element
): Uint8Array | null {
	const fragments = pixelElement.fragments ?? [];
	if (!fragments.length) return null;
	const frames = parseInt(dataSet.string("x00280008") ?? "1", 10) || 1;
	// One frame: every fragment belongs to it, whatever the offset table says.
	if (frames === 1) {
		return dicomParser.readEncapsulatedPixelDataFromFragments(
			dataSet,
			pixelElement,
			0,
			fragments.length
		);
	}
	// Several frames with no offset table: rebuild it from the JPEG markers.
	const offsets = pixelElement.basicOffsetTable?.length
		? pixelElement.basicOffsetTable
		: dicomParser.createJPEGBasicOffsetTable(dataSet, pixelElement);
	return dicomParser.readEncapsulatedImageFrame(dataSet, pixelElement, 0, offsets);
}

/**
 * Read the stored pixel values of the first frame, decompressing JPEG Lossless.
 * Returns null when there is no pixel data, the encoding is not one we can
 * decode, or the data is shorter than Rows × Columns × SamplesPerPixel says.
 *
 * Decoding a full-size X-ray costs hundreds of milliseconds, so this belongs on
 * the one image being shown, never in a per-file loop (dicomToRow does not call it).
 */
export function readFirstFrameValues(dataSet: dicomParser.DataSet): FrameValues | null {
	const pixelElement = dataSet.elements[PIXEL_DATA_TAG];
	if (!pixelElement) return null;

	const rows = dataSet.uint16("x00280010");
	const cols = dataSet.uint16("x00280011");
	if (!rows || !cols) return null;
	const samplesPerPixel = dataSet.uint16("x00280002") ?? 1;
	const signed = (dataSet.uint16("x00280103") ?? 0) === 1;
	const nSamples = rows * cols * samplesPerPixel;
	const transferSyntax = transferSyntaxOf(dataSet);

	if (UNCOMPRESSED_TRANSFER_SYNTAXES.includes(transferSyntax)) {
		const bits = dataSet.uint16("x00280100") ?? 16;
		const bytesPerSample = bits === 16 ? 2 : 1;
		if (pixelElement.length < nSamples * bytesPerSample) return null;
		// slice() copies into a fresh buffer so the typed-array view is aligned
		const bytes = dataSet.byteArray.slice(
			pixelElement.dataOffset,
			pixelElement.dataOffset + nSamples * bytesPerSample
		);
		if (bytesPerSample === 1) return bytes;
		return signed
			? new Int16Array(bytes.buffer, 0, nSamples)
			: new Uint16Array(bytes.buffer, 0, nSamples);
	}

	if (JPEG_LOSSLESS_TRANSFER_SYNTAXES.includes(transferSyntax)) {
		const frame = encapsulatedFirstFrame(dataSet, pixelElement);
		if (!frame) return null;
		let decoded: Uint8Array | Uint16Array;
		try {
			decoded = new JpegLosslessDecoder().decode(
				frame.buffer as ArrayBuffer,
				frame.byteOffset,
				frame.byteLength
			);
		} catch {
			return null;
		}
		if (decoded.length < nSamples) return null;
		if (decoded instanceof Uint16Array && signed) {
			// Same bits, read as two's complement (PixelRepresentation = 1)
			return new Int16Array(decoded.buffer, decoded.byteOffset, nSamples);
		}
		return decoded.subarray(0, nSamples);
	}

	return null;
}

/**
 * Render the DICOM pixel data to a PNG data URL — same approach as the Python
 * preview scripts: rescale (slope/intercept), apply window centre/width, map to
 * 0-255 grayscale. Returns null for encodings readFirstFrameValues cannot read.
 */
export function renderDicomImage(dataSet: dicomParser.DataSet): string | null {
	const frame = readFirstFrameValues(dataSet);
	if (!frame) return null;

	const rows = dataSet.uint16("x00280010")!;
	const cols = dataSet.uint16("x00280011")!;
	const samplesPerPixel = dataSet.uint16("x00280002") ?? 1;
	const photometric = (dataSet.string("x00280004") ?? "MONOCHROME2").trim();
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
	if (samplesPerPixel === 3) {
		if (!(frame instanceof Uint8Array)) return null;
		for (let i = 0; i < nPx; i++) {
			imgData.data[i * 4] = frame[i * 3];
			imgData.data[i * 4 + 1] = frame[i * 3 + 1];
			imgData.data[i * 4 + 2] = frame[i * 3 + 2];
			imgData.data[i * 4 + 3] = 255;
		}
		ctx.putImageData(imgData, 0, 0);
		return canvas.toDataURL("image/png");
	}

	// Grayscale (CT / MR / X-ray / OP)
	const values = Float32Array.from(frame, (v) => v * slope + intercept);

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
	/** The parsed file, for the all-tags viewer (listAllTags). */
	dataSet: dicomParser.DataSet;
}

/** Convenience: parse a buffer and return the tag row, the rendered image and the parse. */
export function readDicom(buffer: ArrayBuffer): DicomParseResult {
	const dataSet = parseDicomBuffer(buffer);
	return { row: dicomToRow(dataSet), imageUrl: renderDicomImage(dataSet), dataSet };
}

/** Parse a buffer for its tag row only — no pixel decoding or rendering. */
export function readDicomRow(buffer: ArrayBuffer): Record<string, unknown> {
	return dicomToRow(parseDicomBuffer(buffer));
}

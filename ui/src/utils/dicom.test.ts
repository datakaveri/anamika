import { describe, it, expect } from "bun:test";
import { readFileSync } from "fs";
import { join } from "path";
import {
	CONFIGURABLE_TAGS,
	describePixelEncoding,
	dicomToRow,
	listAllTags,
	parseDicomBuffer,
	readDicomRow,
	readFirstFrameValues,
	transferSyntaxOf,
} from "./dicom";
import { BASIC_PROFILE } from "./dicomStandard.generated";
import { buildLookup } from "./dicomDictionary";
import { DICOM_DICTIONARY } from "./dicomDictionary.generated";

// Public JPEG Lossless samples shipped with the decoder package (MIT). Read from
// node_modules so no image — and certainly no patient image — lives in this repo.
const FIXTURES = join(
	import.meta.dir,
	"../../node_modules/jpeg-lossless-decoder-js/tests/data"
);

function fixture(name: string): ArrayBuffer {
	const b = readFileSync(join(FIXTURES, name));
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

/** CRC-32 (IEEE), the checksum the decoder's own tests publish for each sample. */
function crc32(bytes: Uint8Array): number {
	let crc = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) {
		crc ^= bytes[i];
		for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
	}
	return (crc ^ 0xffffffff) >>> 0;
}

const asBytes = (v: ArrayBufferView) =>
	new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

// ── A minimal Explicit VR Little Endian Part-10 file, built in memory ─────────

const LONG_VRS = new Set(["OB", "OW", "SQ", "UN", "UT"]);

function element(group: number, el: number, vr: string, value: Uint8Array): Uint8Array {
	const padded = value.length % 2 ? new Uint8Array([...value, vr === "UI" ? 0 : 0x20]) : value;
	const long = LONG_VRS.has(vr);
	const head = new DataView(new ArrayBuffer(long ? 12 : 8));
	head.setUint16(0, group, true);
	head.setUint16(2, el, true);
	head.setUint8(4, vr.charCodeAt(0));
	head.setUint8(5, vr.charCodeAt(1));
	if (long) head.setUint32(8, padded.length, true);
	else head.setUint16(6, padded.length, true);
	return new Uint8Array([...new Uint8Array(head.buffer), ...padded]);
}

const us = (n: number) => new Uint8Array(new Uint16Array([n]).buffer);
const text = (s: string) => new TextEncoder().encode(s);

const concat = (parts: Uint8Array[]) => {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
};

/** A sequence item (FFFE,E000) of explicit length wrapping `elements`. */
function item(elements: Uint8Array[]): Uint8Array {
	const body = concat(elements);
	const head = new DataView(new ArrayBuffer(8));
	head.setUint16(0, 0xfffe, true);
	head.setUint16(2, 0xe000, true);
	head.setUint32(4, body.length, true);
	return concat([new Uint8Array(head.buffer), body]);
}

/** A Part-10 file: preamble, file meta with `transferSyntax`, then `body` in order. */
function buildDicom(transferSyntax: string, body: Uint8Array[]): ArrayBuffer {
	const meta = element(0x0002, 0x0010, "UI", text(transferSyntax));
	const groupLength = element(0x0002, 0x0000, "UL", new Uint8Array(new Uint32Array([meta.length]).buffer));
	return concat([new Uint8Array(128), text("DICM"), groupLength, meta, ...body]).buffer;
}

function syntheticDicom(transferSyntax: string, pixels: Int16Array): ArrayBuffer {
	return buildDicom(transferSyntax, [
		element(0x0010, 0x0010, "PN", text("Test^Patient")),
		element(0x0028, 0x0002, "US", us(1)),
		element(0x0028, 0x0010, "US", us(2)), // Rows
		element(0x0028, 0x0011, "US", us(2)), // Columns
		element(0x0028, 0x0100, "US", us(16)),
		element(0x0028, 0x0103, "US", us(1)), // signed
		element(0x7fe0, 0x0010, "OW", asBytes(pixels)),
	]);
}

/**
 * The shape of the Panchkula X-rays' headers, minus their values: identifying
 * tags outside the old fixed list, an empty one, a vendor private group and a
 * request sequence carrying an ID of its own.
 */
const EXPORT_LIKE = buildDicom("1.2.840.10008.1.2.1", [
	element(0x0008, 0x002a, "DT", text("20250311101500")), // AcquisitionDateTime
	element(0x0008, 0x0018, "UI", text("1.2.3.4.5")), // SOPInstanceUID
	element(0x0008, 0x0060, "CS", text("DX")), // Modality
	element(0x0008, 0x1010, "SH", text("XRAY01")), // StationName
	element(0x0009, 0x0010, "LO", text("VENDOR")), // private creator
	element(0x0009, 0x1001, "LO", text("DOE^JANE")), // private value
	element(0x0010, 0x0010, "PN", text("DOE^JANE")), // PatientName
	element(0x0010, 0x21b0, "LT", new Uint8Array()), // AdditionalPatientHistory, empty
	element(0x0018, 0x1000, "LO", text("SN-4417")), // DeviceSerialNumber
	element(0x0028, 0x0010, "US", us(512)), // Rows
	element(
		0x0040,
		0x0275,
		"SQ",
		item([element(0x0040, 0x1001, "SH", text("RP-77"))]) // RequestedProcedureID
	), // RequestAttributesSequence
]);

describe("readFirstFrameValues — JPEG Lossless", () => {
	it("decodes 16-bit signed Process 14 (.4.57) to the published checksum", () => {
		const ds = parseDicomBuffer(fixture("jpeg_lossless_sel1.dcm"));
		expect(transferSyntaxOf(ds)).toBe("1.2.840.10008.1.2.4.57");
		const v = readFirstFrameValues(ds);
		expect(v).toBeInstanceOf(Int16Array); // PixelRepresentation = 1
		expect(v!.length).toBe(256 * 256);
		expect(crc32(asBytes(v!))).toBe(3476557349);
	});

	it("decodes 8-bit SV1 (.4.70, the PACS export syntax) to the published checksum", () => {
		const ds = parseDicomBuffer(fixture("jpeg_lossless_sel1-8bit.dcm"));
		expect(transferSyntaxOf(ds)).toBe("1.2.840.10008.1.2.4.70");
		const v = readFirstFrameValues(ds);
		expect(v).toBeInstanceOf(Uint8Array);
		expect(v!.length).toBe(512 * 512);
		expect(crc32(asBytes(v!))).toBe(2307286885);
	});

	it("decodes colour to interleaved RGB samples", () => {
		const ds = parseDicomBuffer(fixture("jpeg_lossless_sel1-rgb.dcm"));
		const v = readFirstFrameValues(ds);
		expect(v).toBeInstanceOf(Uint8Array);
		expect(v!.length).toBe(3072 * 2048 * 3);
		expect(crc32(asBytes(v!))).toBe(1560195967);
	});
});

describe("readFirstFrameValues — uncompressed and unsupported", () => {
	const pixels = new Int16Array([-5, 0, 7, 300]);

	it("reads Explicit VR Little Endian 16-bit signed pixels unchanged", () => {
		const ds = parseDicomBuffer(syntheticDicom("1.2.840.10008.1.2.1", pixels));
		const v = readFirstFrameValues(ds);
		expect(v).toBeInstanceOf(Int16Array);
		expect(Array.from(v!)).toEqual([-5, 0, 7, 300]);
	});

	it("returns null for an encoding it cannot decode (JPEG 2000)", () => {
		const ds = parseDicomBuffer(syntheticDicom("1.2.840.10008.1.2.4.90", pixels));
		expect(readFirstFrameValues(ds)).toBeNull();
	});

	it("returns null when the pixel data is shorter than Rows × Columns", () => {
		const ds = parseDicomBuffer(syntheticDicom("1.2.840.10008.1.2.1", new Int16Array([1, 2])));
		expect(readFirstFrameValues(ds)).toBeNull();
	});
});

describe("readDicomRow", () => {
	it("returns tags without needing to decode compressed pixels", () => {
		const row = readDicomRow(fixture("jpeg_lossless_sel1-8bit.dcm"));
		expect(row.Rows).toBe(512);
		expect(row.Columns).toBe(512);
		expect(row.PixelDataBytes).toBeGreaterThan(0);
	});
});

describe("dicomToRow — the configurable tags", () => {
	const row = dicomToRow(parseDicomBuffer(EXPORT_LIKE));

	it("offers identifying tags the old fixed 31 missed", () => {
		expect(row.AcquisitionDateTime).toBe("20250311101500");
		expect(row.StationName).toBe("XRAY01");
		expect(row.DeviceSerialNumber).toBe("SN-4417");
	});

	it("keeps the context tags, numbers as numbers", () => {
		expect(row.Modality).toBe("DX");
		expect(row.Rows).toBe(512);
	});

	it("offers a sequence as one removable tag, described by its item count", () => {
		expect(row.RequestAttributesSequence).toBe("1 item");
		// Nested tags are matched by keyword wherever they appear, so the nested
		// one is not a separate top-level column.
		expect(row).not.toHaveProperty("RequestedProcedureID");
	});

	it("leaves out private tags, file meta and empty tags", () => {
		const keys = Object.keys(row);
		expect(keys.some((k) => k.startsWith("x0009") || k.includes("Private"))).toBe(false);
		expect(row).not.toHaveProperty("TransferSyntaxUID");
		expect(Object.values(CONFIGURABLE_TAGS).some((t) => t.tag.startsWith("0002"))).toBe(false);
		expect(row).not.toHaveProperty("AdditionalPatientHistory");
	});

	it("puts patient tags first", () => {
		const tagKeys = Object.keys(row).filter((k) => !k.startsWith("PixelData"));
		expect(tagKeys[0]).toBe("PatientName");
	});
});

describe("dicomToRow — pixel summary", () => {
	it("does not pass compressed bytes off as pixel values, or report undefined length", () => {
		const row = readDicomRow(fixture("jpeg_lossless_sel1-8bit.dcm"));
		expect(row).not.toHaveProperty("PixelDataSample");
		expect(row.PixelDataBytes as number).toBeGreaterThan(0);
		expect(row.PixelDataBytes as number).toBeLessThan(0xffffffff);
	});

	it("samples stored pixels when they are not compressed", () => {
		const row = dicomToRow(parseDicomBuffer(syntheticDicom("1.2.840.10008.1.2.1", new Int16Array([1, 2, 3, 4]))));
		expect(row.PixelDataSample).toBeDefined();
		expect(row.PixelDataBytes).toBe(8);
	});
});

describe("listAllTags — the read-only view", () => {
	const lookup = buildLookup(DICOM_DICTIONARY);
	const entries = listAllTags(parseDicomBuffer(EXPORT_LIKE), lookup);
	const byTag = (tag: string) => entries.find((e) => e.tag === tag);

	it("includes what the configurable row filters out", () => {
		expect(byTag("00020010")?.value).toBe("1.2.840.10008.1.2.1");
		expect(byTag("00020010")?.keyword).toBe("TransferSyntaxUID");
		expect(byTag("00091001")?.isPrivate).toBe(true);
		expect(byTag("00091001")?.value).toBe("DOE^JANE");
	});

	it("expands sequence items beneath their sequence", () => {
		const at = entries.findIndex((e) => e.tag === "00400275");
		expect(entries[at + 1]).toMatchObject({ tag: "", value: "Item 1", depth: 1 });
		expect(entries[at + 2]).toMatchObject({ tag: "00401001", keyword: "RequestedProcedureID", value: "RP-77", depth: 2 });
	});

	it("describes compressed pixel data instead of dumping it", () => {
		const pixel = listAllTags(parseDicomBuffer(fixture("jpeg_lossless_sel1-8bit.dcm"))).find(
			(e) => e.tag === "7fe00010"
		);
		expect(pixel?.value).toMatch(/^<compressed, \d+ fragments?, \d+ bytes>$/);
	});
});

describe("describePixelEncoding", () => {
	it("names JPEG Lossless SV1 as compressed, lossless", () => {
		expect(describePixelEncoding(parseDicomBuffer(fixture("jpeg_lossless_sel1-8bit.dcm")))).toMatchObject({
			transferSyntax: "1.2.840.10008.1.2.4.70",
			name: "JPEG Lossless SV1",
			compression: "lossless",
		});
	});

	it("names Explicit VR Little Endian as uncompressed", () => {
		expect(describePixelEncoding(parseDicomBuffer(EXPORT_LIKE)).compression).toBe("none");
	});
});

describe("the generated standard tables", () => {
	it("carry the Basic Profile actions the profiles rely on", () => {
		expect(BASIC_PROFILE["00100010"]).toEqual(["PatientName", "PN", "Z"]);
		expect(BASIC_PROFILE["00080018"][2]).toBe("U");
		expect(BASIC_PROFILE["00400275"]).toEqual(["RequestAttributesSequence", "SQ", "X"]);
	});

	it("keep the context tags out of the profile, so nothing seeds them", () => {
		["00080060", "00080070", "00180015", "00280010", "00280011", "00280100"].forEach((tag) => {
			expect(BASIC_PROFILE[tag]).toBeUndefined();
			expect(CONFIGURABLE_TAGS[tag]).toBeDefined();
		});
	});

	it("resolve repeating groups in the dictionary", () => {
		const lookup = buildLookup(DICOM_DICTIONARY);
		expect(lookup("60023000")?.keyword).toBe("OverlayData");
		expect(lookup("00100010")).toEqual({ vr: "PN", keyword: "PatientName" });
		expect(lookup("00091001")).toBeUndefined();
	});
});

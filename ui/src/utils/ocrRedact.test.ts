import { describe, it, expect } from "bun:test";
import { redactText, unmasked, OcrResult } from "./ocrRedact";
import { jpegSize, jpegsToPdf } from "./jpegsToPdf";

describe("redactText", () => {
	it("replaces every occurrence, longest value first so a full name is not split", () => {
		const text = "Ramesh Kumar Verma, s/o Ramesh. Mob 98765 43210. Ramesh Kumar Verma signed.";
		const out = redactText(text, [
			{ label: "PERSON", text: "Ramesh" },
			{ label: "PERSON", text: "Ramesh Kumar Verma" },
			{ label: "PHONE", text: "98765 43210" },
		]);
		expect(out).toBe("[PERSON], s/o [PERSON]. Mob [PHONE]. [PERSON] signed.");
	});

	it("treats regex characters in a value literally and ignores blank values", () => {
		expect(redactText("PAN (ABCPV1234K) ok", [{ label: "PAN", text: "(ABCPV1234K)" }, { label: "X", text: " " }]))
			.toBe("PAN [PAN] ok");
	});
});

describe("unmasked", () => {
	it("lists only detections the service could not place on the page", () => {
		const r: OcrResult = {
			text: "",
			pages: [],
			entities: [
				{ label: "PERSON", text: "a", page: 1, located: true },
				{ label: "PERSON", text: "b", page: 1, located: false },
			],
		};
		expect(unmasked(r).map((e) => e.text)).toEqual(["b"]);
		expect(unmasked({ ...r, docx: "" })).toEqual([]);
	});
});

// Smallest valid baseline JPEG header up to SOF0: SOI, APP0 (JFIF), SOF0 3x2.
const tinyJpeg = (w: number, h: number) =>
	new Uint8Array([
		0xff, 0xd8,
		0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
		0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
		0xff, 0xd9,
	]);

describe("jpegsToPdf", () => {
	it("reads the size from the SOF marker", () => {
		expect(jpegSize(tinyJpeg(1400, 990))).toEqual({ width: 1400, height: 990 });
	});

	it("writes one page per image with a valid xref table", async () => {
		const pdf = new Uint8Array(await jpegsToPdf([tinyJpeg(990, 1400), tinyJpeg(1400, 990)]).arrayBuffer());
		const s = new TextDecoder("latin1").decode(pdf);
		expect(s.startsWith("%PDF-1.4")).toBe(true);
		expect(s).toContain("/Count 2");
		expect(s.match(/\/Type \/Page /g)?.length).toBe(2);
		expect(s).toContain("/MediaBox [0 0 595.41 842]"); // portrait A4 height
		expect(s).toContain("/MediaBox [0 0 842 595.41]"); // landscape
		// every xref offset points at "<n> 0 obj"
		const xref = Number(s.match(/startxref\n(\d+)/)![1]);
		const rows = s.slice(xref).split("\n").slice(3).filter((l) => / 00000 n $/.test(l));
		rows.forEach((row, k) => expect(s.slice(Number(row.slice(0, 10))).startsWith(`${k + 1} 0 obj`)).toBe(true));
		expect(rows.length).toBe(8); // catalog, pages, then page + content + image per page
	});
});

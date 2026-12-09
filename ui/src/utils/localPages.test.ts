import { describe, it, expect } from "bun:test";
import { fitScale, isLocalType, LOCAL_LONG_SIDE } from "./localPages";

describe("fitScale", () => {
	it("brings the long side of an A4 page (pt) to the target", () => {
		const s = fitScale(595, 842);
		expect(Math.round(842 * s)).toBe(LOCAL_LONG_SIDE);
	});

	it("shrinks a large scan", () => {
		expect(fitScale(4000, 3000, 2000, 1)).toBe(0.5);
	});

	it("never enlarges past the cap (images use 1, so they are never upscaled)", () => {
		expect(fitScale(300, 200, 2000, 1)).toBe(1);
		expect(fitScale(100, 100, 2000, 2)).toBe(2);
	});

	it("brings a small PDF page (A6, pt) up to the target too: no cap by default", () => {
		expect(Math.round(420 * fitScale(298, 420))).toBe(LOCAL_LONG_SIDE);
	});

	it("rejects a page with no size", () => {
		expect(() => fitScale(0, 0)).toThrow();
	});
});

describe("isLocalType", () => {
	it("accepts PDFs and browser-drawable images, any case", () => {
		for (const n of ["a.pdf", "B.PDF", "c.png", "d.jpg", "e.JPEG", "f.webp", "g.bmp"]) expect(isLocalType(n)).toBe(true);
	});

	it("rejects Word, TIFF and unknown types", () => {
		for (const n of ["a.docx", "b.tif", "c.tiff", "d.heic", "noext"]) expect(isLocalType(n)).toBe(false);
	});
});

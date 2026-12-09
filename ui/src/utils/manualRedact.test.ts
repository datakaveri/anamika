import { describe, it, expect } from "bun:test";
import { ManualBox, parseSession, piiCsv, piiRows, redactedText, sessionJson, stillVisible } from "./manualRedact";
import { OcrResult } from "./ocrRedact";

const result: OcrResult = {
	text: "Name Surendralal, father Ram Lal. Mob 98765 43210",
	pages: [{ original: "", masked: "" }, { original: "", masked: "" }],
	entities: [
		{ label: "PERSON", text: "Surendralal", page: 1, located: false },
		{ label: "PERSON", text: "Ram Lal", page: 1, located: true },
		{ label: "PHONE", text: "98765 43210", page: 2, located: false },
	],
};
const box = (over: Partial<ManualBox>): ManualBox => ({ id: "b", page: 1, x: 1, y: 1, w: 10, h: 10, label: "PERSON", text: "", ...over });

describe("manual redaction", () => {
	it("a box that covers an unplaced detection makes it 'Manually redacted' and no longer visible", () => {
		const manual = [box({ id: "b1", covers: 0 })];
		expect(stillVisible(result, manual).map((e) => e.text)).toEqual(["98765 43210"]);
		const rows = piiRows(result, manual);
		expect(rows.find((r) => r.text === "Surendralal")!.masked).toBe("Manually redacted");
		expect(rows.find((r) => r.text === "Ram Lal")!.masked).toBe("Yes");
		expect(rows.find((r) => r.text === "98765 43210")!.masked).toBe("Not on page");
		expect(rows).toHaveLength(3); // a covering box adds no row of its own
	});

	it("a box over something undetected adds a row with its typed text, and the text is redacted", () => {
		const manual = [box({ id: "b2", page: 2, covers: undefined, label: "ADDRESS", text: "father" })];
		const rows = piiRows(result, manual);
		expect(rows).toHaveLength(4);
		expect(rows[rows.length - 1]).toMatchObject({ page: 2, label: "ADDRESS", text: "father", masked: "Manually redacted" });
		expect(redactedText(result, manual)).toBe("Name [PERSON], [ADDRESS] [PERSON]. Mob [PHONE]");
	});

	it("an untyped box still shows in the list", () => {
		const rows = piiRows(result, [box({ id: "b3", covers: undefined })]);
		expect(rows.some((r) => r.text === "(text not entered)" && r.masked === "Manually redacted")).toBe(true);
	});

	it("CSV has a BOM, a header and quotes values with commas", () => {
		const csv = piiCsv([{ file: "a.pdf", page: 1, label: "ADDRESS", text: "H No 5, Hisar", masked: "Manually redacted" }]);
		expect(csv.startsWith("﻿file,page,type,value,masked\r\n")).toBe(true);
		expect(csv).toContain('a.pdf,1,ADDRESS,"H No 5, Hisar",Manually redacted');
	});

	it("session round-trips and rejects other JSON", () => {
		const entries = [{ name: "a.pdf", bytes: 5, engine: "chandra" as const, result, manual: [box({ covers: 0 })] }];
		expect(parseSession(sessionJson(entries))).toEqual(entries);
		expect(() => parseSession('{"items":[]}')).toThrow();
	});
});

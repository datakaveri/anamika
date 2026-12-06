import { describe, expect, test } from "bun:test";
import { anamikaApps, anamikaAvailable, isConfidentialApp, usesAnamika } from "./anamikaConfig";

describe("per-application switch", () => {
	test("unset env: new path hidden, every application on today's path", () => {
		expect(anamikaAvailable("")).toBe(false);
		expect(anamikaApps("", [])).toEqual([]);
		expect(anamikaApps("", ["kanon"])).toEqual([]); // apps without a URL still do nothing
		expect(usesAnamika("kanon", "", ["kanon"])).toBe(false);
	});
	test("URL alone changes no application", () => {
		expect(anamikaAvailable("https://ao")).toBe(true);
		expect(anamikaApps("https://ao", [])).toEqual([]);
	});
	test("only listed, known applications switch", () => {
		expect(anamikaApps("https://ao", ["kanon", " nope", "ocr"])).toEqual(["kanon", "ocr"]);
		expect(usesAnamika("dp", "https://ao", ["kanon"])).toBe(false);
	});
	test("dp is deferred: ignored even when listed, so it keeps today's path", () => {
		expect(anamikaApps("https://ao", ["dp", "kanon"])).toEqual(["kanon"]);
		expect(usesAnamika("dp", "https://ao", ["dp"])).toBe(false);
	});
	test("OCR is not confidential compute", () => {
		expect(isConfidentialApp("ocr")).toBe(false);
		expect(isConfidentialApp("kanon")).toBe(true);
	});
});

import { reversalAvailable } from "./anamikaConfig";
describe("reversalAvailable", () => {
	test("only with the AO path on and detokenize listed", () => {
		expect(reversalAvailable("", ["detokenize"])).toBe(false);
		expect(reversalAvailable("https://ao", ["kanon"])).toBe(false);
		expect(reversalAvailable("https://ao", ["kanon", "detokenize"])).toBe(true);
	});
});

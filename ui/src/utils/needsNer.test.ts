import { describe, expect, it } from "bun:test";
import { configNeedsNer } from "./needsNer";

const buf = (o: unknown) => new TextEncoder().encode(JSON.stringify(o)).buffer as ArrayBuffer;

describe("configNeedsNer", () => {
	it("is true only when free_text_anonymization is enabled", () => {
		expect(configNeedsNer(buf({ data_type: "t", t: { free_text_anonymization: { enabled: true, columns: ["x"] } } }))).toBe(true);
		expect(configNeedsNer(buf({ data_type: "f", f: { fhir_bundle: true, free_text_anonymization: { enabled: true, paths: ["a"] } } }))).toBe(true);
		expect(configNeedsNer(buf({ data_type: "t", t: { free_text_anonymization: { enabled: false } } }))).toBe(false);
		expect(configNeedsNer(buf({ data_type: "t", t: { suppress: ["name"] } }))).toBe(false);
	});

	it("is false for unreadable or missing config", () => {
		expect(configNeedsNer(null)).toBe(false);
		expect(configNeedsNer(new TextEncoder().encode("\u0000not json").buffer as ArrayBuffer)).toBe(false);
	});
});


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

describe("configNeedsNer for DICOM (2026-11-23)", () => {
	const dicom = (block: Record<string, unknown>) =>
		buf({ data_type: "xray", format: "dicom", dicom_deidentify: { default_action: "keep", tag_actions: {}, ...block } });

	it("is true for a free_text_anonymization tag or the pixel switch", () => {
		expect(configNeedsNer(dicom({ tag_actions: { StudyDescription: { action: "free_text_anonymization" } } }))).toBe(true);
		expect(configNeedsNer(dicom({ shared_ner: { pixel_text: true, minimum_confidence: 0.75, model_labels: ["PERSON"] } }))).toBe(true);
	});

	it("is false for an ordinary DICOM config", () => {
		expect(configNeedsNer(dicom({ tag_actions: { PatientName: { action: "suppress" } } }))).toBe(false);
		expect(configNeedsNer(dicom({ shared_ner: { pixel_text: false } }))).toBe(false);
	});
});

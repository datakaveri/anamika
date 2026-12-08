import { describe, it, expect } from "bun:test";
import {
	buildDicomConfig,
	dicomConfigWarnings,
	DicomConfigError,
	findDoubleAssignedTags,
	FIXED_DICOM_CONFIG,
	matchingProfile,
	readTagTechniques,
	seedMaskingParams,
	seedProfile,
	validateDicomConfig,
} from "./dicomConfig";
import {
	DICOM_TECHNIQUES,
	isFreeTextTag,
	isIdentifyingTag,
	isSequenceTag,
	isUidTag,
	type DicomTechnique,
} from "@/types/dicomTypes";
import { buildTagsCsv, sendableTags } from "./dicomTagsForAssistant";

/** A tag row shaped like the one dicomToRow produces. */
const TAG_ROW = {
	PixelDataSample: "[1,2,3]",
	PixelDataBytes: 8175616,
	PatientName: "DOE^JANE^A",
	PatientID: "MRN0042",
	PatientBirthDate: "19780412",
	StudyDate: "20240301",
	StudyDescription: "CHEST PA — Jane Doe",
	AccessionNumber: "ACC900",
	StudyInstanceUID: "1.2.840.113619.2.55.3",
	Modality: "DX",
};
const PRESENT_TAGS = Object.keys(TAG_ROW);

/** seedProfile output flattened to tag → technique, as the UI form would hold it. */
const profileMap = (profile: "basic" | "safe"): Record<string, DicomTechnique> => {
	const map: Record<string, DicomTechnique> = {};
	const seeded = seedProfile(profile, PRESENT_TAGS);
	(Object.entries(seeded) as [DicomTechnique, string[]][]).forEach(([technique, tags]) =>
		tags.forEach((tag) => {
			map[tag] = technique;
		})
	);
	return map;
};

describe("DICOM_TECHNIQUES", () => {
	it("is exactly what the DICOM application implements, with nothing invented", () => {
		// No generalize / date_shift / uid_remap, and no free_text_anonymization —
		// the DICOM app has none of them, and offering one would emit a config
		// instructing work that cannot happen.
		expect([...DICOM_TECHNIQUES]).toEqual([
			"suppress",
			"hashing_with_salt",
			"encrypt",
			"masking",
			"tokenization",
			"charcloak",
		]);
	});
});

describe("buildDicomConfig", () => {
	it("keeps the four fields the previous fixed config sent", () => {
		const config = buildDicomConfig({}, "chest_xray", "chest_xray.dcm");
		expect(config.data_type).toBe("chest_xray");
		expect(config.dataset_name).toBe("chest_xray.dcm");
		expect(config.format).toBe("dicom");
		expect(config.operations).toContain("dicom_deidentify");
	});

	it("flattens the per-technique tag arrays into one tag_actions map", () => {
		const config = buildDicomConfig(
			{ suppress: ["PatientName"], hashing_with_salt: ["PatientID"] },
			"x",
			"x.dcm"
		);
		expect(config.dicom_deidentify.tag_actions).toEqual({
			PatientName: { action: "suppress" },
			PatientID: { action: "hashing_with_salt" },
		});
	});

	it("lists the techniques in use as operations, so an unsupported one is caught up front", () => {
		const config = buildDicomConfig(
			{ suppress: ["PatientName"], tokenization: ["AccessionNumber"] },
			"x",
			"x.dcm"
		);
		expect(config.operations).toEqual(["dicom_deidentify", "suppress", "tokenization"]);
	});

	it("carries masking and encrypt params through from the same fields the tabular flow uses", () => {
		const config = buildDicomConfig(
			{
				masking: ["PatientBirthDate"],
				masking_params: { PatientBirthDate: { masking_char: "*", characters_to_mask: [5, 6, 7, 8] } },
				encrypt: ["PatientID"],
				encrypt_params: { PatientID: { format_preserving: true } },
			},
			"x",
			"x.dcm"
		);
		expect(config.dicom_deidentify.tag_actions.PatientBirthDate).toEqual({
			action: "masking",
			masking_char: "*",
			characters_to_mask: [5, 6, 7, 8],
		});
		expect(config.dicom_deidentify.tag_actions.PatientID).toEqual({
			action: "encrypt",
			format_preserving: true,
		});
	});

	it("never emits a tag action for the pixel row keys", () => {
		// A stale config could name them; the pixels are the redaction pass's job.
		const config = buildDicomConfig(
			{ suppress: ["PatientName", "PixelDataSample", "PixelDataBytes"] },
			"x",
			"x.dcm"
		);
		expect(Object.keys(config.dicom_deidentify.tag_actions)).toEqual(["PatientName"]);
	});

	it("emits the fixed half regardless of what the form holds", () => {
		const config = buildDicomConfig(
			{ dicom_options: { temp_dir: "/app/output", pixel: { method: "blur" } } } as never,
			"x",
			"x.dcm"
		);
		expect(config.dicom_deidentify.temp_dir).toBe(FIXED_DICOM_CONFIG.temp_dir);
		expect(config.dicom_deidentify.emit_uid_crosswalk).toBe(false);
		expect(config.dicom_deidentify.emit_pixel_text_report).toBe(false);
		expect(config.dicom_deidentify.fail_on_unparsable).toBe(true);
		expect(config.dicom_deidentify.default_action).toBe("keep");
	});

	it("always blacks out and always verifies burned-in text", () => {
		// No longer a choice: blur is partially reversible on text, which is the one
		// thing this pass exists to prevent.
		const config = buildDicomConfig({}, "x", "x.dcm");
		expect(config.dicom_deidentify.pixel).toEqual({
			redact_burned_in_text: true,
			method: "black",
			verify: true,
		});
	});

	it("emits no field for a setting the enclave does not offer", () => {
		const block = buildDicomConfig({}, "x", "x.dcm").dicom_deidentify as Record<string, unknown>;
		["remove_private_tags", "remove_curves_and_overlays", "date_shift_days"].forEach((key) => {
			expect(key in block).toBe(false);
		});
	});

	it("throws rather than emitting a technique the enclave could not honour", () => {
		expect(() => buildDicomConfig({ uid_remap: ["StudyInstanceUID"] }, "x", "x.dcm")).not.toThrow();
		// An unknown technique cannot come from the form fields (they are read by
		// name), so validate() guards the map itself.
		expect(() => {
			const bad = { StudyInstanceUID: "uid_remap" } as never;
			if (validateDicomConfig(bad)) throw new DicomConfigError(validateDicomConfig(bad)!);
		}).toThrow(DicomConfigError);
	});

	it("ignores a field named after a removed technique", () => {
		// A saved session from an earlier draft could still carry either of these.
		const config = buildDicomConfig(
			{
				uid_remap: ["StudyInstanceUID"],
				free_text_anonymization: ["StudyDescription"],
				suppress: ["PatientName"],
			},
			"x",
			"x.dcm"
		);
		expect(Object.keys(config.dicom_deidentify.tag_actions)).toEqual(["PatientName"]);
	});
});

describe("readTagTechniques", () => {
	it("reads the same live-form fields the tabular panels write", () => {
		expect(
			readTagTechniques({ suppress: ["PatientName"], tokenization: ["AccessionNumber"] })
		).toEqual({ PatientName: "suppress", AccessionNumber: "tokenization" });
	});

	it("ignores non-tag row keys and junk entries", () => {
		expect(readTagTechniques({ suppress: ["PixelDataBytes", "", 7, "PatientName"] })).toEqual({
			PatientName: "suppress",
		});
	});

	it("resolves a tag claimed by two techniques deterministically", () => {
		expect(readTagTechniques({ suppress: ["PatientID"], tokenization: ["PatientID"] })).toEqual({
			PatientID: "tokenization",
		});
	});
});

describe("validateDicomConfig", () => {
	it("accepts an empty assignment — it is weak, not invalid", () => {
		expect(validateDicomConfig({})).toBeNull();
	});

	it("accepts every technique in the set", () => {
		DICOM_TECHNIQUES.forEach((technique) => {
			expect(validateDicomConfig({ PatientName: technique })).toBeNull();
		});
	});

	it("rejects a technique outside the set", () => {
		expect(validateDicomConfig({ StudyDate: "date_shift" as never })).toContain("date_shift");
		expect(
			validateDicomConfig({ StudyDescription: "free_text_anonymization" as never })
		).toContain("free_text_anonymization");
	});
});

describe("seedProfile", () => {
	it("basic removes every identifying tag", () => {
		const seeded = seedProfile("basic", PRESENT_TAGS);
		expect(seeded.suppress.sort()).toEqual(
			["AccessionNumber", "PatientBirthDate", "PatientID", "PatientName", "StudyDate"].sort()
		);
	});

	it("safe keeps records joinable and the birth year readable", () => {
		const seeded = seedProfile("safe", PRESENT_TAGS);
		expect(seeded.hashing_with_salt.sort()).toEqual(["AccessionNumber", "PatientID"]);
		expect(seeded.masking).toEqual(["PatientBirthDate"]);
		expect(seeded.suppress.sort()).toEqual(["PatientName", "StudyDate"]);
	});

	it("never touches a free-text description", () => {
		// Nothing can redact a name out of a description while keeping the
		// description, and deleting it takes the clinical text too — so no profile
		// decides that on the user's behalf.
		["basic", "safe"].forEach((profile) => {
			const all = Object.values(seedProfile(profile as "basic" | "safe", PRESENT_TAGS)).flat();
			expect(all).not.toContain("StudyDescription");
		});
	});

	it("never seeds a UID — no available technique can act on one correctly", () => {
		// Type 1 attributes: blanking makes an invalid file, and a hash is not a
		// valid UID. Left unassigned so the enclave applies its own UID policy.
		["basic", "safe"].forEach((profile) => {
			const all = Object.values(seedProfile(profile as "basic" | "safe", PRESENT_TAGS)).flat();
			expect(all).not.toContain("StudyInstanceUID");
		});
	});

	it("never seeds a non-identifying tag or a pixel key", () => {
		const all = Object.values(seedProfile("basic", PRESENT_TAGS)).flat();
		expect(all).not.toContain("Modality");
		expect(all).not.toContain("PixelDataSample");
		expect(all).not.toContain("PixelDataBytes");
	});

	it("only seeds tags the file actually carries", () => {
		expect(Object.values(seedProfile("basic", ["PatientName"])).flat()).toEqual(["PatientName"]);
	});
});

describe("seedMaskingParams", () => {
	it("masks a birth date down to its year, so the technique is not a no-op", () => {
		// DICOM dates are YYYYMMDD, so 5-8 is exactly the month and day.
		expect(seedMaskingParams("safe", PRESENT_TAGS)).toEqual({
			PatientBirthDate: { masking_char: "*", characters_to_mask: [5, 6, 7, 8] },
		});
	});

	it("has nothing to add for a profile that assigns no masking", () => {
		expect(seedMaskingParams("basic", PRESENT_TAGS)).toEqual({});
	});
});

describe("matchingProfile", () => {
	it("names an assignment that matches a profile exactly", () => {
		expect(matchingProfile(profileMap("basic"), PRESENT_TAGS)).toBe("basic");
		expect(matchingProfile(profileMap("safe"), PRESENT_TAGS)).toBe("safe");
	});

	it("reports custom once anything diverges", () => {
		expect(matchingProfile({ PatientName: "suppress" }, PRESENT_TAGS)).toBe("custom");
	});
});

describe("dicomConfigWarnings", () => {
	it("says nothing when a profile is applied in full", () => {
		expect(dicomConfigWarnings(profileMap("basic"), PRESENT_TAGS)).toEqual([]);
		expect(dicomConfigWarnings(profileMap("safe"), PRESENT_TAGS)).toEqual([]);
	});

	it("names identifying tags left unassigned — the hazard of a per-tag model", () => {
		const warnings = dicomConfigWarnings({ PatientName: "suppress" }, PRESENT_TAGS);
		expect(warnings.length).toBe(1);
		expect(warnings[0]).toContain("PatientID");
		expect(warnings[0]).toContain("StudyDate");
		// Not PHI, and never flagged.
		expect(warnings[0]).not.toContain("Modality");
		// No technique can act on a UID correctly, so it is not the user's problem.
		expect(warnings[0]).not.toContain("StudyInstanceUID");
		// Descriptions are deliberately left alone; the panel says so instead of
		// warning about a tag no profile assigns.
		expect(warnings[0]).not.toContain("StudyDescription");
	});

	it("warns that blanking a UID produces a file a reader may reject", () => {
		const warnings = dicomConfigWarnings(
			{ ...profileMap("basic"), StudyInstanceUID: "suppress" },
			PRESENT_TAGS
		);
		expect(warnings.length).toBe(1);
		expect(warnings[0]).toContain("StudyInstanceUID");
		expect(warnings[0]).toContain("mandatory");
	});

	it("names a tag claimed by two techniques, and which action actually runs", () => {
		const slice = { suppress: ["PatientID"], hashing_with_salt: ["PatientID"] };
		const warnings = dicomConfigWarnings(
			readTagTechniques(slice),
			["PatientID"],
			findDoubleAssignedTags(slice)
		);
		expect(warnings[0]).toContain("PatientID");
		expect(warnings[0]).toContain("suppress, hashing_with_salt");
		expect(warnings[0]).toContain("Only hashing_with_salt");
	});
});

describe("tag classification — driven by PS3.15 Annex E, not a fixed list", () => {
	it("treats tags the old fixed list missed as identifying", () => {
		// Each of these was in a real PACS export with a value, and each would have
		// been written through unchanged and unwarned.
		[
			"AcquisitionDateTime",
			"InstanceCreationDate",
			"StudyTime",
			"StationName",
			"InstitutionalDepartmentName",
			"DeviceSerialNumber",
			"DetectorID",
			"StudyID",
			"PregnancyStatus",
			"RequestAttributesSequence",
		].forEach((tag) => expect(isIdentifyingTag(tag)).toBe(true));
	});

	it("keeps context tags, UIDs and free text out of the identifying set", () => {
		["Modality", "Manufacturer", "BodyPartExamined", "Rows"].forEach((tag) =>
			expect(isIdentifyingTag(tag)).toBe(false)
		);
		["StudyInstanceUID", "SOPInstanceUID", "ReferencedSOPInstanceUID"].forEach((tag) => {
			expect(isUidTag(tag)).toBe(true);
			expect(isIdentifyingTag(tag)).toBe(false);
		});
		["StudyDescription", "RequestedProcedureDescription", "DerivationDescription", "PatientComments"].forEach(
			(tag) => {
				expect(isFreeTextTag(tag)).toBe(true);
				expect(isIdentifyingTag(tag)).toBe(false);
			}
		);
	});

	it("knows a sequence from its VR", () => {
		expect(isSequenceTag("RequestAttributesSequence")).toBe(true);
		expect(isSequenceTag("PatientName")).toBe(false);
	});

	it("seeds the wider set — a sequence is removed whole under both profiles", () => {
		const present = ["PatientName", "AcquisitionDateTime", "StationName", "RequestAttributesSequence", "Modality"];
		(["basic", "safe"] as const).forEach((profile) => {
			expect(seedProfile(profile, present).suppress.sort()).toEqual(
				["AcquisitionDateTime", "PatientName", "RequestAttributesSequence", "StationName"].sort()
			);
		});
	});
});

describe("sequences", () => {
	it("accepts suppress, which empties the sequence", () => {
		expect(validateDicomConfig({ RequestAttributesSequence: "suppress" })).toBeNull();
	});

	it("rejects any other technique — the enclave would recurse and ignore it", () => {
		const error = validateDicomConfig({ RequestAttributesSequence: "hashing_with_salt" });
		expect(error).toContain("RequestAttributesSequence");
		expect(error).toContain("sequence");
		expect(() =>
			buildDicomConfig({ hashing_with_salt: ["RequestAttributesSequence"] }, "dicom", "x")
		).toThrow(DicomConfigError);
	});
});

describe("dicomConfigWarnings — a long unassigned list", () => {
	it("names the first twelve and counts the rest", () => {
		const present = [
			"PatientName", "PatientID", "PatientBirthDate", "PatientSex", "PatientAge",
			"StudyDate", "SeriesDate", "AcquisitionDate", "ContentDate", "StudyTime",
			"SeriesTime", "AcquisitionTime", "ContentTime", "StationName", "StudyID",
		];
		const [warning] = dicomConfigWarnings({}, present);
		expect(warning).toStartWith("15 identifying tags");
		expect(warning).toContain("and 3 more");
		expect(warning).not.toContain("StudyID");
	});
});

describe("dicomTagsForAssistant", () => {
	it("sends the tags, and not the pixel data", () => {
		expect(sendableTags(TAG_ROW)).not.toContain("PixelDataSample");
		expect(sendableTags(TAG_ROW)).not.toContain("PixelDataBytes");
		expect(sendableTags(TAG_ROW)).toContain("PatientName");
	});

	it("produces a header row of tags and one row of values", () => {
		const lines = buildTagsCsv(TAG_ROW).split("\n");
		expect(lines.length).toBe(2);
		expect(lines[0].startsWith("PatientName,")).toBe(true);
		expect(lines[1].startsWith("DOE^JANE^A,")).toBe(true);
	});

	it("quotes values containing commas so columns cannot shift", () => {
		const csv = buildTagsCsv({ PatientAddress: "123 Main St, Springfield", PatientID: "MRN1" });
		expect(csv).toBe('PatientAddress,PatientID\n"123 Main St, Springfield",MRN1');
	});
});

// 2026-11-23: free_text_anonymization through the shared NER engine.
describe("buildDicomConfig with the shared NER engine", () => {
	it("emits nothing new when no tag uses it and the pixel switch is off", () => {
		const cfg = buildDicomConfig({ suppress: ["PatientName"] }, "xray", "x.dcm", { sharedNer: true });
		expect(cfg.dicom_deidentify.shared_ner).toBeUndefined();
		expect(cfg.operations).toEqual(["dicom_deidentify", "suppress"]);
	});

	it("assigns free_text_anonymization and adds the shared_ner defaults", () => {
		const cfg = buildDicomConfig(
			{ suppress: ["PatientName"], free_text_anonymization: ["StudyDescription", "PatientName", "StudyDate"] },
			"xray",
			"x.dcm",
			{ sharedNer: true }
		);
		expect(cfg.dicom_deidentify.tag_actions.StudyDescription).toEqual({ action: "free_text_anonymization" });
		// an explicit Remove wins; a date VR holds no typed text
		expect(cfg.dicom_deidentify.tag_actions.PatientName).toEqual({ action: "suppress" });
		expect(cfg.dicom_deidentify.tag_actions.StudyDate).toBeUndefined();
		expect(cfg.operations).toContain("free_text_anonymization");
		expect(cfg.dicom_deidentify.shared_ner).toEqual({
			pixel_text: false,
			minimum_confidence: 0.75,
			model_labels: ["PERSON"],
		});
	});

	it("sends the pixel switch on its own", () => {
		const cfg = buildDicomConfig({ shared_ner_pixel_text: true }, "xray", "x.dcm", { sharedNer: true });
		expect(cfg.dicom_deidentify.shared_ner?.pixel_text).toBe(true);
		expect(cfg.operations).toEqual(["dicom_deidentify"]);
	});

	it("ignores both fields while the flag is off", () => {
		const cfg = buildDicomConfig(
			{ free_text_anonymization: ["StudyDescription"], shared_ner_pixel_text: true },
			"xray",
			"x.dcm",
			{ sharedNer: false }
		);
		expect(cfg.dicom_deidentify.tag_actions).toEqual({});
		expect(cfg.dicom_deidentify.shared_ner).toBeUndefined();
	});
});

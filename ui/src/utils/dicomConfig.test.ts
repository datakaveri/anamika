import { describe, it, expect } from "bun:test";
import {
	buildDicomConfig,
	dicomConfigWarnings,
	DicomConfigError,
	findDoubleAssignedTags,
	FIXED_DICOM_CONFIG,
	matchingProfile,
	readDicomOptions,
	readTagTechniques,
	seedProfile,
	validateDicomConfig,
} from "./dicomConfig";
import { DICOM_OPTION_DEFAULTS, type DicomOptions } from "@/types/dicomTypes";
import { buildTagsCsv, sendableTags } from "./dicomTagsForAssistant";

const options = (overrides: Partial<DicomOptions> = {}): DicomOptions => ({
	...DICOM_OPTION_DEFAULTS,
	...overrides,
});

/** A tag row shaped like the one dicomToRow produces. */
const TAG_ROW = {
	PixelDataSample: "[1,2,3]",
	PixelDataBytes: 8175616,
	PatientName: "DOE^JANE^A",
	PatientID: "MRN0042",
	PatientBirthDate: "19780412",
	StudyDate: "20240301",
	StudyDescription: "CHEST PA — Jane Doe",
	StudyInstanceUID: "1.2.840.113619.2.55.3",
	Modality: "DX",
};
const PRESENT_TAGS = Object.keys(TAG_ROW);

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
			{
				suppress: ["PatientName"],
				hashing_with_salt: ["PatientID"],
				uid_remap: ["StudyInstanceUID"],
			},
			"x",
			"x.dcm"
		);
		expect(config.dicom_deidentify.tag_actions).toEqual({
			PatientName: { action: "suppress" },
			PatientID: { action: "hashing_with_salt" },
			StudyInstanceUID: { action: "uid_remap" },
		});
	});

	it("lists the techniques in use as operations, so an unsupported one is caught up front", () => {
		const config = buildDicomConfig(
			{ suppress: ["PatientName"], uid_remap: ["StudyInstanceUID"] },
			"x",
			"x.dcm"
		);
		expect(config.operations).toEqual(["dicom_deidentify", "suppress", "uid_remap"]);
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
			{ dicom_options: { ...DICOM_OPTION_DEFAULTS, temp_dir: "/app/output" } } as never,
			"x",
			"x.dcm"
		);
		expect(config.dicom_deidentify.temp_dir).toBe(FIXED_DICOM_CONFIG.temp_dir);
		expect(config.dicom_deidentify.emit_uid_crosswalk).toBe(false);
		expect(config.dicom_deidentify.emit_pixel_text_report).toBe(false);
		expect(config.dicom_deidentify.fail_on_unparsable).toBe(true);
		expect(config.dicom_deidentify.default_action).toBe("keep");
	});

	it("defaults the file-level options to the safe side", () => {
		const config = buildDicomConfig({}, "x", "x.dcm");
		expect(config.dicom_deidentify.pixel).toEqual({
			redact_burned_in_text: true,
			method: "black",
			verify: true,
		});
		expect(config.dicom_deidentify.remove_private_tags).toBe(true);
		expect(config.dicom_deidentify.remove_curves_and_overlays).toBe(true);
	});

	it("drops the date shift when no tag is being shifted", () => {
		const config = buildDicomConfig(
			{ suppress: ["StudyDate"], dicom_options: options({ date_shift_days: 90 }) },
			"x",
			"x.dcm"
		);
		expect(config.dicom_deidentify.date_shift_days).toBe(0);
	});

	it("carries the date shift when a tag is being shifted", () => {
		const config = buildDicomConfig(
			{ date_shift: ["StudyDate"], dicom_options: options({ date_shift_days: -90 }) },
			"x",
			"x.dcm"
		);
		expect(config.dicom_deidentify.date_shift_days).toBe(-90);
	});

	it("never asks the enclave to verify a redaction that did not run", () => {
		const config = buildDicomConfig(
			{ dicom_options: options({ redact_burned_in_text: false, verify_pixels: true }) },
			"x",
			"x.dcm"
		);
		expect(config.dicom_deidentify.pixel.verify).toBe(false);
	});

	it("throws rather than emitting a policy the enclave could not honour", () => {
		expect(() =>
			buildDicomConfig(
				{ date_shift: ["StudyDate"], dicom_options: options({ date_shift_days: 0 }) },
				"x",
				"x.dcm"
			)
		).toThrow(DicomConfigError);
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
		// suppress comes before tokenization in DICOM_TECHNIQUES, so the later one
		// wins — the point is that it is decided, not that it is arbitrary.
		expect(readTagTechniques({ suppress: ["PatientID"], tokenization: ["PatientID"] })).toEqual({
			PatientID: "tokenization",
		});
	});
});

describe("validateDicomConfig", () => {
	it("accepts an empty assignment — it is weak, not invalid", () => {
		expect(validateDicomConfig({}, options())).toBeNull();
	});

	it("rejects a zero-day shift, which would silently leave dates untouched", () => {
		expect(
			validateDicomConfig({ StudyDate: "date_shift" }, options({ date_shift_days: 0 }))
		).toContain("0 days");
	});

	it("ignores the shift value when nothing is being shifted", () => {
		expect(
			validateDicomConfig({ StudyDate: "suppress" }, options({ date_shift_days: 0 }))
		).toBeNull();
	});

	it("rejects an out-of-range shift", () => {
		expect(
			validateDicomConfig({ StudyDate: "date_shift" }, options({ date_shift_days: 99999 }))
		).toContain("±3650");
	});

	it("rejects an unknown pixel method", () => {
		expect(
			validateDicomConfig({}, options({ pixel_method: "swirl" as never }))
		).toContain("swirl");
	});
});

describe("readDicomOptions", () => {
	it("returns the defaults for an absent block", () => {
		expect(readDicomOptions(undefined)).toEqual(DICOM_OPTION_DEFAULTS);
	});

	it("preserves a false the user actually set", () => {
		// asBool must not treat `false` as "missing" and restore the default true.
		expect(readDicomOptions({ redact_burned_in_text: false }).redact_burned_in_text).toBe(false);
	});

	it("coerces a non-integer shift back to the default", () => {
		expect(readDicomOptions({ date_shift_days: "soon" }).date_shift_days).toBe(
			DICOM_OPTION_DEFAULTS.date_shift_days
		);
	});
});

describe("seedProfile", () => {
	it("basic removes every identifying tag and remaps the UIDs", () => {
		const seeded = seedProfile("basic", PRESENT_TAGS);
		expect(seeded.suppress.sort()).toEqual(
			["PatientBirthDate", "PatientID", "PatientName", "StudyDate", "StudyDescription"].sort()
		);
		expect(seeded.uid_remap).toEqual(["StudyInstanceUID"]);
	});

	it("safe keeps records joinable and dates comparable", () => {
		const seeded = seedProfile("safe", PRESENT_TAGS);
		expect(seeded.hashing_with_salt).toEqual(["PatientID"]);
		expect(seeded.generalize).toEqual(["PatientBirthDate"]);
		expect(seeded.date_shift).toEqual(["StudyDate"]);
		expect(seeded.free_text_anonymization).toEqual(["StudyDescription"]);
		expect(seeded.uid_remap).toEqual(["StudyInstanceUID"]);
	});

	it("never seeds a non-identifying tag or a pixel key", () => {
		const all = Object.values(seedProfile("basic", PRESENT_TAGS)).flat();
		expect(all).not.toContain("Modality");
		expect(all).not.toContain("PixelDataSample");
		expect(all).not.toContain("PixelDataBytes");
	});

	it("only seeds tags the file actually carries", () => {
		const seeded = seedProfile("basic", ["PatientName"]);
		expect(Object.values(seeded).flat()).toEqual(["PatientName"]);
	});
});

describe("matchingProfile", () => {
	it("names an assignment that matches a profile exactly", () => {
		const toMap = (profile: "basic" | "safe") => {
			const seeded = seedProfile(profile, PRESENT_TAGS);
			const map: Record<string, string> = {};
			Object.entries(seeded).forEach(([technique, tags]) =>
				tags.forEach((tag) => { map[tag] = technique; })
			);
			return map as never;
		};
		expect(matchingProfile(toMap("basic"), PRESENT_TAGS)).toBe("basic");
		expect(matchingProfile(toMap("safe"), PRESENT_TAGS)).toBe("safe");
	});

	it("reports custom once anything diverges", () => {
		expect(matchingProfile({ PatientName: "suppress" }, PRESENT_TAGS)).toBe("custom");
	});
});

describe("dicomConfigWarnings", () => {
	it("says nothing when the basic profile is applied in full", () => {
		const seeded = seedProfile("basic", PRESENT_TAGS);
		const map: Record<string, never> = {};
		Object.entries(seeded).forEach(([technique, tags]) =>
			tags.forEach((tag) => { map[tag] = technique as never; })
		);
		expect(dicomConfigWarnings(map, options(), PRESENT_TAGS)).toEqual([]);
	});

	it("names identifying tags left unassigned — the hazard of a per-tag model", () => {
		const warnings = dicomConfigWarnings({ PatientName: "suppress" }, options(), PRESENT_TAGS);
		expect(warnings.length).toBe(1);
		expect(warnings[0]).toContain("PatientID");
		expect(warnings[0]).toContain("StudyInstanceUID");
		// Not PHI, and never flagged as unassigned.
		expect(warnings[0]).not.toContain("Modality");
	});

	it("names a tag claimed by two techniques, and which action actually runs", () => {
		const slice = { suppress: ["StudyInstanceUID"], uid_remap: ["StudyInstanceUID"] };
		const warnings = dicomConfigWarnings(
			readTagTechniques(slice),
			options(),
			["StudyInstanceUID"],
			findDoubleAssignedTags(slice)
		);
		expect(warnings[0]).toContain("StudyInstanceUID");
		expect(warnings[0]).toContain("suppress, uid_remap");
		expect(warnings[0]).toContain("Only uid_remap");
	});

	it("warns when burned-in text is left in the pixels", () => {
		const seeded = seedProfile("basic", PRESENT_TAGS);
		const map: Record<string, never> = {};
		Object.entries(seeded).forEach(([technique, tags]) =>
			tags.forEach((tag) => { map[tag] = technique as never; })
		);
		const warnings = dicomConfigWarnings(map, options({ redact_burned_in_text: false }), PRESENT_TAGS);
		expect(warnings.length).toBe(1);
		expect(warnings[0]).toContain("pixels");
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

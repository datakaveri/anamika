/**
 * SPIDEr DICOM de-identification (skald-dicom) configuration.
 *
 * Technique and action names are literal snake_case identifiers and are part of
 * the enclave contract — they are not display strings and must not be prettified.
 *
 * The config is shaped like the CSV one, deliberately: you pick TAGS per
 * technique exactly as you pick columns per technique everywhere else, using the
 * same panels, the same live-form fields (`values[data_type].suppress`, …) and
 * the same Privacy Assistant. A DICOM tag row is already a row of named values —
 * `dicomToRow` turns a file into `{ PatientName: "…", PatientID: "…" }` and
 * `extractColumnNames` feeds those keys into `datasetColumns` — so "column" and
 * "tag" were the same object all along. The earlier design grouped tags into
 * eight fixed buckets with one action each, which meant learning a second
 * configuration model for the sake of one format.
 *
 * Three techniques exist here that the tabular flow has no use for
 * (`generalize`, `date_shift`, `uid_remap`), and three settings apply to the
 * file rather than to any tag (pixel redaction, private tags, overlays).
 *
 * @see docs/dicom-deidentify-config-contract.md for the enclave-side contract.
 */

import { PHI_TAG_KEYWORDS } from "@/utils/dicom";

/**
 * Per-tag techniques.
 *
 * The first seven are the tabular techniques, unchanged in name and meaning, so
 * a suggestion the Privacy Assistant makes for a column applies to a tag without
 * translation. The last three are DICOM-only.
 */
export const DICOM_TECHNIQUES = [
	"suppress",
	"hashing_with_salt",
	"encrypt",
	"masking",
	"tokenization",
	"charcloak",
	"free_text_anonymization",
	"generalize",
	"date_shift",
	"uid_remap",
] as const;
export type DicomTechnique = (typeof DICOM_TECHNIQUES)[number];

/** The three that only exist for DICOM — they get their own panels. */
export const DICOM_ONLY_TECHNIQUES: DicomTechnique[] = [
	"generalize",
	"date_shift",
	"uid_remap",
];

/**
 * Row keys that are not DICOM tags and must never be offered as one.
 *
 * `dicomToRow` puts a pixel sample and a byte count at the front of the row so
 * the preview shows what the image carries. They travel through
 * `extractColumnNames` into `datasetColumns` like any other key, so without this
 * the technique dropdowns would offer "hash the pixel data", which the enclave
 * cannot honour — the pixels are handled by the redaction pass, not a tag action.
 */
export const NON_TAG_ROW_KEYS = ["PixelDataSample", "PixelDataBytes"];

export const isSelectableTag = (keyword: string) => !NON_TAG_ROW_KEYS.includes(keyword);

/** Tags whose value is a UID — only `uid_remap` or leaving them alone applies. */
export const UID_TAGS = ["StudyInstanceUID", "SeriesInstanceUID", "SOPInstanceUID"];

/** Tags whose value is a date — the ones `date_shift` and `generalize` are for. */
export const DATE_TAGS = ["StudyDate", "SeriesDate", "AcquisitionDate", "PatientBirthDate"];

/** Free-text tags that routinely hide a hand-typed patient name. */
export const FREE_TEXT_TAGS = ["StudyDescription", "SeriesDescription"];

/** Tags identifying a person directly that want a stable pseudonym, not deletion. */
export const LINKABLE_ID_TAGS = ["PatientID", "AccessionNumber"];

/**
 * Not PHI, and what a downstream reader needs to know what the image even is.
 * Never seeded into a technique by a profile.
 */
export const MODALITY_CONTEXT_TAGS = [
	"Modality",
	"BodyPartExamined",
	"Manufacturer",
	"Rows",
	"Columns",
	"BitsAllocated",
];

/**
 * Every tag a de-identification pass is expected to act on.
 *
 * Sourced from `PHI_TAG_KEYWORDS` (the policy list the DICOM service already
 * mirrors) plus the categories above that it does not cover — dates other than
 * the birth date, descriptions, and UIDs are all identifying without being
 * "PHI tags" in the narrow sense.
 */
export const IDENTIFYING_TAGS: string[] = Array.from(
	new Set([...PHI_TAG_KEYWORDS, ...DATE_TAGS, ...FREE_TEXT_TAGS, ...UID_TAGS])
);

/**
 * Named starting points, as tag → technique.
 *
 * A profile is a seed, not a mode: applying one fills the technique fields and
 * the user edits from there, exactly as a pre-configured sample dataset does in
 * the tabular flow.
 *
 * basic  Remove everything identifying. What the old fixed config did, and the
 *        default — a user who opens this page, reads nothing and clicks through
 *        must get no less de-identification than they got before this panel
 *        existed.
 * safe   De-identified but still analysable: stable pseudonyms so records join,
 *        coarsened demographics, shifted dates, descriptions redacted in place.
 */
export type DicomProfileName = "basic" | "safe";

const basicFor = (tag: string): DicomTechnique =>
	UID_TAGS.includes(tag) ? "uid_remap" : "suppress";

const safeFor = (tag: string): DicomTechnique => {
	if (UID_TAGS.includes(tag)) return "uid_remap";
	if (LINKABLE_ID_TAGS.includes(tag)) return "hashing_with_salt";
	if (FREE_TEXT_TAGS.includes(tag)) return "free_text_anonymization";
	if (tag === "PatientBirthDate" || tag === "PatientAge") return "generalize";
	if (DATE_TAGS.includes(tag)) return "date_shift";
	return "suppress";
};

export const PROFILE_TECHNIQUE_FOR: Record<DicomProfileName, (tag: string) => DicomTechnique> = {
	basic: basicFor,
	safe: safeFor,
};

/** How burned-in text found in the pixel data is covered. */
export const PIXEL_METHODS = ["black", "blur"] as const;
export type PixelMethod = (typeof PIXEL_METHODS)[number];

/**
 * The settings that apply to the file rather than to any one tag.
 *
 * Held in the form at `values[data_type].dicom_options`, beside the per-tag
 * technique arrays, so everything about a DICOM run lives in one place.
 */
export interface DicomOptions {
	redact_burned_in_text: boolean;
	pixel_method: PixelMethod;
	/** Re-run text detection over the redacted pixels and fail if any survives. */
	verify_pixels: boolean;
	remove_private_tags: boolean;
	remove_curves_and_overlays: boolean;
	/** One constant offset for every tag assigned `date_shift`. Must be non-zero. */
	date_shift_days: number;
}

export const DICOM_OPTION_DEFAULTS: DicomOptions = {
	redact_burned_in_text: true,
	pixel_method: "black",
	verify_pixels: true,
	remove_private_tags: true,
	remove_curves_and_overlays: true,
	date_shift_days: 90,
};

/** Per-tag entry in the emitted config. Params mirror the tabular equivalents. */
export interface DicomTagAction {
	action: DicomTechnique;
	/** masking only. */
	masking_char?: string;
	/** masking only — 1-based character positions. */
	characters_to_mask?: number[];
	/** encrypt only. */
	format_preserving?: boolean;
}

/** What the enclave receives. The fixed half is not user-, URL-, or API-settable. */
export interface DicomPipelineConfig {
	data_type: string;
	dataset_name: string;
	operations: string[];
	format: "dicom";
	dicom_deidentify: {
		input_dir: string;
		output_dir: string;
		temp_dir: string;
		emit_pixel_text_report: false;
		emit_uid_crosswalk: false;
		fail_on_unparsable: true;

		/** Tags not listed in tag_actions. Always "keep" — see the contract doc. */
		default_action: "keep";
		tag_actions: Record<string, DicomTagAction>;
		date_shift_days: number;
		pixel: {
			redact_burned_in_text: boolean;
			method: PixelMethod;
			verify: boolean;
		};
		remove_private_tags: boolean;
		remove_curves_and_overlays: boolean;
	};
}

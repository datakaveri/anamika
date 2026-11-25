/**
 * SPIDEr DICOM de-identification (skald-dicom) configuration.
 *
 * Technique names are literal snake_case identifiers and are part of the enclave
 * contract — they are not display strings and must not be prettified.
 *
 * The config is shaped like the CSV one, deliberately: you pick TAGS per
 * technique exactly as you pick columns per technique everywhere else, using the
 * same panels, the same live-form fields (`values[data_type].suppress`, …) and
 * the same Privacy Assistant. A DICOM tag row is already a row of named values —
 * `dicomToRow` turns a file into `{ PatientName: "…", PatientID: "…" }` and
 * `extractColumnNames` feeds those keys into `datasetColumns` — so "column" and
 * "tag" are the same object.
 *
 * The technique set is EXACTLY what the enclave implements for DICOM, and nothing
 * more. An earlier draft invented three DICOM-only techniques (`generalize`,
 * `date_shift`, `uid_remap`) and offered `free_text_anonymization`, none of which
 * the DICOM application has — so configuring them would have produced a document
 * instructing work that cannot happen. Anything not expressible with the six
 * below is left to the enclave's own policy rather than described in a config
 * that lies.
 *
 * @see docs/dicom-deidentify-config-contract.md for the enclave-side contract.
 */

import { CONFIGURABLE_TAGS_BY_KEYWORD } from "@/utils/dicom";

/**
 * Per-tag techniques — a subset of the k-anonymisation set, unchanged in name
 * and meaning.
 *
 * Because these are the same identifiers the tabular flow uses, a Privacy
 * Assistant suggestion for a column applies to a tag without translation and the
 * enclave's existing per-technique implementations are reusable as-is.
 *
 * `free_text_anonymization` is not in this list. Since 2026-11-23 the DICOM
 * application has it (skald-dicom 2.0.0-ner.1: the shared NER engine via the
 * NER TEE), but it is offered from the "Also Applied" panel, not as a technique
 * chip, and only behind the dicom_shared_ner flag — see DICOM_NER_TECHNIQUE.
 */
export const DICOM_TECHNIQUES = [
	"suppress",
	"hashing_with_salt",
	"encrypt",
	"masking",
	"tokenization",
	"charcloak",
] as const;
export type DicomTechnique = (typeof DICOM_TECHNIQUES)[number];

/**
 * Redact the personal data INSIDE a free-text tag, keep the rest (2026-11-23):
 * "XR CHEST PA - RAMESH KUMAR" -> "XR CHEST PA - [PERSON]". Same identifier and
 * meaning as the tabular technique; the enclave asks the shared NER engine. If
 * the engine can't be reached, the enclave blanks the tag instead (never writes
 * it out unchecked). Read from `values[data_type].free_text_anonymization`.
 */
export const DICOM_NER_TECHNIQUE = "free_text_anonymization" as const;
export type DicomTagTechnique = DicomTechnique | typeof DICOM_NER_TECHNIQUE;

/** Tag VRs that hold typed text, i.e. where free_text_anonymization can act. */
export const NER_TEXT_VRS = new Set(["LO", "LT", "ST", "UT", "SH", "PN", "UC"]);

/** A tag free_text_anonymization can be assigned to. */
export const isNerTextTag = (keyword: string) => {
	const entry = standardEntry(keyword);
	return Boolean(entry && NER_TEXT_VRS.has(entry.vr));
};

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

/** What the standard says about a keyword, if it is one the UI can configure. */
const standardEntry = (keyword: string) => CONFIGURABLE_TAGS_BY_KEYWORD[keyword];

/**
 * Tags whose value is a UID — VR UI, or a sequence the standard says to treat
 * as one ("U").
 *
 * Left out of every profile, and out of the unassigned-tag warning, because none
 * of the six techniques can act on one correctly: the instance UIDs are Type 1
 * (mandatory, non-empty), so `suppress` produces a file that is invalid DICOM,
 * and a hash or token is not a valid UID unless it is format-preserving in the
 * UID sense. The enclave remaps the study/series/instance UIDs itself when they
 * are left unassigned.
 *
 * They stay selectable, because a user who knows their consumer tolerates it may
 * want one; assigning `suppress` to one earns a warning instead of silence.
 */
export const isUidTag = (keyword: string) => {
	const entry = standardEntry(keyword);
	return entry?.vr === "UI" || entry?.action === "U";
};

/**
 * Sequences. The enclave can remove one whole (`suppress` empties it) and
 * otherwise recurses into its items, matching nested tags by their own keyword —
 * so any other technique on a sequence would be silently ignored, and the config
 * is rejected instead of claiming it.
 */
export const isSequenceTag = (keyword: string) => standardEntry(keyword)?.vr === "SQ";

const FREE_TEXT_VRS = new Set(["LT", "ST", "UT"]);

/**
 * Free-text tags, left untouched by every profile.
 *
 * Long-text VRs and anything the standard names a Description. With no
 * `free_text_anonymization` for DICOM, the only two options are keeping the text
 * or deleting it whole, and deleting it takes "CHEST PA" along with any name
 * someone typed in — so no profile does either automatically. These stay
 * selectable, so a user who knows their descriptions are dirty can suppress them
 * by hand, and the panel lists the ones passing through.
 *
 * Excluded from identifying tags for the same reason UIDs are: a tag no profile
 * assigns should not produce an unassigned-tag warning the user cannot act on
 * without losing clinical context.
 */
export const isFreeTextTag = (keyword: string) => {
	const entry = standardEntry(keyword);
	if (!entry?.action) return false;
	return FREE_TEXT_VRS.has(entry.vr) || keyword.endsWith("Description");
};

/** Tags identifying a person directly that want a stable pseudonym, not deletion. */
export const LINKABLE_ID_TAGS = ["PatientID", "AccessionNumber"];

/**
 * Every tag a profile assigns, and the set the unassigned-tag warning covers:
 * anything PS3.15 Annex E's Basic Profile acts on (see CONFIGURABLE_TAGS), less
 * UIDs and free text — see isUidTag and isFreeTextTag. Both remain selectable by
 * hand. Context tags such as Modality are not in the profile, so they are never
 * identifying.
 */
export const isIdentifyingTag = (keyword: string) =>
	Boolean(standardEntry(keyword)?.action) && !isUidTag(keyword) && !isFreeTextTag(keyword);

/**
 * Masking positions that leave a date's year and blank the month and day.
 *
 * DICOM dates are `YYYYMMDD`, so characters 5-8 are exactly the month and day:
 * "19780412" becomes "1978****". With no `generalize` technique available, this
 * is how a birth date gets coarsened to a year using a technique the enclave
 * already implements.
 */
export const DATE_TO_YEAR_MASK_POSITIONS = [5, 6, 7, 8];
export const DATE_MASK_CHAR = "*";

/**
 * Named starting points, as tag → technique.
 *
 * A profile is a seed, not a mode: applying one fills the technique fields and
 * the user edits from there, exactly as a pre-configured sample dataset does in
 * the tabular flow.
 *
 * basic  Remove every identifying tag — everything PS3.15 Annex E's Basic Profile
 *        acts on, bar UIDs and free text. The
 *        default — a user who opens this page, reads nothing and clicks through
 *        must get no less de-identification than they got before this panel
 *        existed.
 * safe   De-identified but still analysable: stable pseudonyms so records join
 *        and the birth date coarsened to its year, with everything else removed.
 */
export type DicomProfileName = "basic" | "safe";

const basicFor = (): DicomTechnique => "suppress";

const safeFor = (tag: string): DicomTechnique => {
	if (LINKABLE_ID_TAGS.includes(tag)) return "hashing_with_salt";
	if (tag === "PatientBirthDate") return "masking";
	return "suppress";
};

export const PROFILE_TECHNIQUE_FOR: Record<DicomProfileName, (tag: string) => DicomTechnique> = {
	basic: basicFor,
	safe: safeFor,
};

/** Per-tag entry in the emitted config. Params mirror the tabular equivalents. */
export interface DicomTagAction {
	action: DicomTagTechnique;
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
		/** Burned-in text is always blacked out and always verified. Not a choice. */
		pixel: {
			redact_burned_in_text: true;
			method: "black";
			verify: true;
		};

		/** Tags not listed in tag_actions. Always "keep" — see the contract doc. */
		default_action: "keep";
		tag_actions: Record<string, DicomTagAction>;
		/**
		 * Shared NER engine settings (2026-11-23), present only when a tag uses
		 * free_text_anonymization or burned-in text is to be checked too.
		 */
		shared_ner?: DicomSharedNer;
	};
}

export interface DicomSharedNer {
	/** Also run the engine over burned-in text; its hits are redacted in addition. */
	pixel_text: boolean;
	minimum_confidence: number;
	/** Model types acted on; rule hits (IDs, phones, e-mails, dates) always count. */
	model_labels: ("PERSON" | "LOCATION" | "ORGANIZATION")[];
}

/**
 * PERSON only by default: the engine reads upper-case radiology text such as
 * "CHEST PA" or "KV" as ORGANIZATION (0.77-1.0 in a 2026-11-23 probe).
 */
export const DEFAULT_SHARED_NER: DicomSharedNer = {
	pixel_text: false,
	minimum_confidence: 0.75,
	model_labels: ["PERSON"],
};

import {
	DATE_MASK_CHAR,
	DATE_TO_YEAR_MASK_POSITIONS,
	DEFAULT_SHARED_NER,
	DICOM_NER_TECHNIQUE,
	DICOM_TECHNIQUES,
	isNerTextTag,
	PROFILE_TECHNIQUE_FOR,
	isIdentifyingTag,
	isSelectableTag,
	isSequenceTag,
	isUidTag,
	type DicomPipelineConfig,
	type DicomSharedNer,
	type DicomProfileName,
	type DicomTagAction,
	type DicomTechnique,
} from "@/types/dicomTypes";
import { dicom_shared_ner } from "@/environments/environments";

/**
 * The half of the DICOM config the user cannot influence.
 *
 * Three of these are security boundaries rather than defaults, and the reasons
 * are worth stating where someone might be tempted to make them configurable:
 *
 *   temp_dir            Must stay under /tmp. Any path beneath /app/output would
 *                       write the ORIGINAL, still-identified DICOM onto the
 *                       volume that leaves the enclave.
 *   emit_pixel_text_
 *   report              Must stay false. When true the pipeline writes the
 *                       burned-in text it recognised — patient names, MRNs — to
 *                       a plaintext sidecar on the output volume, so the PHI
 *                       survives in readable form even though the pixels were
 *                       blacked out. Exactly the `ocr` flag's failure mode in
 *                       the image pipeline.
 *   emit_uid_crosswalk  Must stay false. Nothing remaps UIDs any more, so there
 *                       is no crosswalk to write — but the flag stays pinned
 *                       because an enclave that grows the capability later must
 *                       not start publishing the map beside the output.
 *
 * The pixel block joined this half when the redaction controls were removed:
 * burned-in text is always blacked out and always verified. Blur was the only
 * alternative and it is partially reversible on text, which is the one thing
 * this pass exists to prevent — so it was a choice between a right answer and a
 * wrong one, which is not a choice worth putting on screen.
 *
 * fail_on_unparsable is not a security boundary but is fixed for a related
 * reason: a DICOM the enclave cannot parse must fail loudly, never pass through
 * un-de-identified on the grounds that nothing could be found to remove.
 *
 * Frozen so a caller cannot mutate the shared object between builds.
 */
export const FIXED_DICOM_CONFIG = Object.freeze({
	input_dir: "/app/data",
	output_dir: "/app/output",
	temp_dir: "/tmp/skald-dicom",
	emit_pixel_text_report: false as const,
	emit_uid_crosswalk: false as const,
	fail_on_unparsable: true as const,
	pixel: Object.freeze({
		redact_burned_in_text: true as const,
		method: "black" as const,
		verify: true as const,
	}),
});

export class DicomConfigError extends Error {}

/** Live-form slice for one DICOM dataset: `values[data_type]`. */
type DicomFormSlice = Record<string, unknown> | undefined;

const asStringArray = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((v): v is string => typeof v === "string" && v.trim() !== "")
		: [];

/**
 * tag → technique, read from the same live-form fields the tabular flow uses.
 *
 * Later techniques win on a duplicate. That cannot normally happen — the
 * selectors filter out already-assigned tags — but a config restored from a
 * saved session or the Privacy Assistant can carry one, and silently applying
 * two actions to the same tag is worse than picking one deterministically.
 */
export function readTagTechniques(slice: DicomFormSlice): Record<string, DicomTechnique> {
	const map: Record<string, DicomTechnique> = {};
	DICOM_TECHNIQUES.forEach((technique) => {
		asStringArray(slice?.[technique])
			.filter(isSelectableTag)
			.forEach((tag) => {
				map[tag] = technique;
			});
	});
	return map;
}

/**
 * Tags claimed by more than one technique.
 *
 * `readTagTechniques` collapses these deterministically so the emitted config
 * never carries two actions for one tag — but that resolution is invisible, and
 * a user who put PatientID in both Remove and Hash is entitled to know only one
 * of them is happening.
 *
 * Reachable because the DICOM page reuses the tabular technique panels, whose
 * getAvailableColumnsFor* helpers exclude tags by their own field list.
 */
export function findDoubleAssignedTags(slice: DicomFormSlice): Record<string, DicomTechnique[]> {
	const claims: Record<string, DicomTechnique[]> = {};
	DICOM_TECHNIQUES.forEach((technique) => {
		asStringArray(slice?.[technique])
			.filter(isSelectableTag)
			.forEach((tag) => {
				claims[tag] = [...(claims[tag] ?? []), technique];
			});
	});
	return Object.fromEntries(Object.entries(claims).filter(([, list]) => list.length > 1));
}

/**
 * Tags for free_text_anonymization (2026-11-23), from
 * `values[data_type].free_text_anonymization`. A tag one of the six techniques
 * also claims is left to that technique (an explicit Remove beats redact-in-
 * place), and so is a tag whose VR holds no typed text.
 *
 * Empty while the dicom_shared_ner flag is off: a saved session from an earlier
 * draft can carry this field, and an enclave on skald-dicom v2.0.0 would reject
 * the action and fail the job.
 */
export function readNerTags(slice: DicomFormSlice, enabled = dicom_shared_ner.enabled): string[] {
	if (!enabled) return [];
	const claimed = readTagTechniques(slice);
	return asStringArray(slice?.[DICOM_NER_TECHNIQUE]).filter(
		(tag) => isSelectableTag(tag) && !claimed[tag] && isNerTextTag(tag)
	);
}

/** The shared_ner block for this slice, or undefined when nothing uses it. */
export function readSharedNer(
	slice: DicomFormSlice,
	enabled = dicom_shared_ner.enabled
): DicomSharedNer | undefined {
	if (!enabled) return undefined;
	const pixelText = slice?.shared_ner_pixel_text === true;
	if (!pixelText && readNerTags(slice, enabled).length === 0) return undefined;
	return { ...DEFAULT_SHARED_NER, pixel_text: pixelText };
}

export function validateDicomConfig(
	tagTechniques: Record<string, DicomTechnique>
): string | null {
	// Reject unknown values rather than forwarding them: the enclave would either
	// fail deep in the pipeline or silently fall back to a default the user did
	// not choose.
	const unknown = Object.entries(tagTechniques).find(
		([, technique]) => !DICOM_TECHNIQUES.includes(technique)
	);
	if (unknown) {
		return `"${unknown[1]}" is not a DICOM technique (tag ${unknown[0]}).`;
	}
	// The enclave empties a sequence on suppress and otherwise recurses into it,
	// matching nested tags by their own keyword — so any other technique on a
	// sequence would be dropped without a word. Say so before the run instead.
	const sequence = Object.entries(tagTechniques).find(
		([tag, technique]) => isSequenceTag(tag) && technique !== "suppress"
	);
	if (sequence) {
		return `${sequence[0]} is a sequence, so the only technique that can act on it is suppress (it is emptied whole); ${sequence[1]} would be ignored. Assign the tags inside it instead — they are matched wherever they appear.`;
	}
	return null;
}

/**
 * Warnings, not errors: choices that are legitimate but weaken the output, or
 * produce a file a reader may reject, and that the user should be told about
 * before the run rather than after it.
 *
 * `presentTags` is what this file actually carries, so the unassigned-tag
 * warning names tags the user can see rather than the whole standard.
 */
/** How many unassigned tags the warning names before it starts counting. */
const MAX_NAMED_TAGS = 12;

export function dicomConfigWarnings(
	tagTechniques: Record<string, DicomTechnique>,
	presentTags: string[],
	doubleAssigned: Record<string, DicomTechnique[]> = {}
): string[] {
	const warnings: string[] = [];

	Object.entries(doubleAssigned).forEach(([tag, claims]) => {
		warnings.push(
			`${tag} is assigned to more than one technique (${claims.join(
				", "
			)}). Only ${tagTechniques[tag]} will be applied — remove it from the others to make that explicit.`
		);
	});

	// The one real hazard of a per-tag model: anything not assigned is kept, so
	// an empty config is a valid config that de-identifies nothing. The profile
	// seed makes that unlikely, but a user who deletes techniques can reach it.
	const unassigned = presentTags.filter((tag) => isIdentifyingTag(tag) && !tagTechniques[tag]);
	if (unassigned.length > 0) {
		// Named in full up to a point, then counted: the list is now the standard's,
		// and a file with forty unassigned dates should not push the rest of the
		// panel off screen.
		const named =
			unassigned.length <= MAX_NAMED_TAGS
				? unassigned.join(", ")
				: `${unassigned.slice(0, MAX_NAMED_TAGS).join(", ")} and ${unassigned.length - MAX_NAMED_TAGS} more`;
		warnings.push(
			`${unassigned.length} identifying tag${unassigned.length === 1 ? "" : "s"} in this file ${
				unassigned.length === 1 ? "has" : "have"
			} no technique assigned and will be written through unchanged: ${named}.`
		);
	}

	// A blanked UID is not a weaker de-identification, it is an invalid file:
	// these are Type 1 attributes and a reader is entitled to reject one that is
	// present and empty.
	const suppressedUids = Object.keys(tagTechniques).filter(
		(tag) => isUidTag(tag) && tagTechniques[tag] === "suppress"
	);
	if (suppressedUids.length > 0) {
		warnings.push(
			`${suppressedUids.join(
				", "
			)} would be blanked. UIDs are mandatory, non-empty attributes, so the result may not load in a DICOM reader — leave them unassigned and let the enclave apply its own UID policy.`
		);
	}

	return warnings;
}

/**
 * Build the DICOM pipeline config. Throws rather than emitting anything the
 * enclave would have to interpret or correct.
 *
 * The per-tag arrays in the live form are flattened into one `tag_actions` map
 * here, at submit time — the same split the tabular flow makes, where selectors
 * read flat arrays and Summary.tsx builds the nested submit shape.
 */
export function buildDicomConfig(
	slice: DicomFormSlice,
	dataType: string,
	datasetName: string,
	{ sharedNer = dicom_shared_ner.enabled }: { sharedNer?: boolean } = {}
): DicomPipelineConfig {
	const tagTechniques = readTagTechniques(slice);

	const problem = validateDicomConfig(tagTechniques);
	if (problem) throw new DicomConfigError(problem);

	const maskingParams = (slice?.masking_params ?? {}) as Record<
		string,
		{ masking_char?: string; characters_to_mask?: number[] }
	>;
	const encryptParams = (slice?.encrypt_params ?? {}) as Record<
		string,
		{ format_preserving?: boolean }
	>;

	const tag_actions: Record<string, DicomTagAction> = {};
	Object.entries(tagTechniques).forEach(([tag, action]) => {
		const entry: DicomTagAction = { action };
		if (action === "masking") {
			const params = maskingParams[tag];
			if (params?.masking_char) entry.masking_char = params.masking_char;
			if (params?.characters_to_mask?.length) {
				entry.characters_to_mask = params.characters_to_mask;
			}
		}
		if (action === "encrypt") {
			entry.format_preserving = Boolean(encryptParams[tag]?.format_preserving);
		}
		tag_actions[tag] = entry;
	});
	// 2026-11-23: redact-in-place via the shared NER engine. Empty unless the
	// dicom_shared_ner flag put the picker on screen, so a build without it
	// emits exactly the config it always did.
	const nerTags = readNerTags(slice, sharedNer);
	nerTags.forEach((tag) => {
		tag_actions[tag] = { action: DICOM_NER_TECHNIQUE };
	});
	const sharedNerBlock = readSharedNer(slice, sharedNer);

	// The techniques actually in use, so the enclave can reject a config naming
	// one it does not implement instead of discovering it mid-file.
	const operations = [
		"dicom_deidentify",
		...Array.from(new Set(Object.values(tagTechniques))),
		...(nerTags.length > 0 ? [DICOM_NER_TECHNIQUE] : []),
	];

	return {
		data_type: dataType,
		dataset_name: datasetName,
		operations,
		format: "dicom",
		dicom_deidentify: {
			...FIXED_DICOM_CONFIG,
			default_action: "keep",
			tag_actions,
			...(sharedNerBlock ? { shared_ner: sharedNerBlock } : {}),
		},
	};
}

/**
 * Seed the technique fields from a named profile.
 *
 * Returns technique → tags for every tag in `presentTags` the profile has an
 * opinion about, so the caller can write them straight into the form. Tags the
 * file does not carry are not seeded — a config naming absent tags is noise the
 * user then has to read past. UIDs are never seeded (see isUidTag).
 */
export function seedProfile(
	profile: DicomProfileName,
	presentTags: string[]
): Record<DicomTechnique, string[]> {
	const techniqueFor = PROFILE_TECHNIQUE_FOR[profile];
	const seeded = {} as Record<DicomTechnique, string[]>;
	DICOM_TECHNIQUES.forEach((technique) => {
		seeded[technique] = [];
	});

	presentTags
		.filter(isSelectableTag)
		.filter(isIdentifyingTag)
		.forEach((tag) => {
			seeded[techniqueFor(tag)].push(tag);
		});

	return seeded;
}

/**
 * The masking parameters a profile implies, as tag → params.
 *
 * Only the safe profile has any: it masks `PatientBirthDate` down to its year.
 * Selecting a column to mask does nothing on its own — the pipeline needs to
 * know WHICH characters — so a profile that assigns masking has to fill these in
 * too, or it would seed a technique that passes the value through unchanged.
 */
export function seedMaskingParams(
	profile: DicomProfileName,
	presentTags: string[]
): Record<string, { masking_char: string; characters_to_mask: number[] }> {
	const seeded = seedProfile(profile, presentTags);
	const params: Record<string, { masking_char: string; characters_to_mask: number[] }> = {};
	seeded.masking.forEach((tag) => {
		params[tag] = {
			masking_char: DATE_MASK_CHAR,
			characters_to_mask: DATE_TO_YEAR_MASK_POSITIONS,
		};
	});
	return params;
}

/** Does this assignment match a named profile exactly? Drives the profile chips. */
export function matchingProfile(
	tagTechniques: Record<string, DicomTechnique>,
	presentTags: string[]
): DicomProfileName | "custom" {
	const named = (Object.keys(PROFILE_TECHNIQUE_FOR) as DicomProfileName[]).find((profile) => {
		const seeded = seedProfile(profile, presentTags);
		const expected: Record<string, DicomTechnique> = {};
		(Object.entries(seeded) as [DicomTechnique, string[]][]).forEach(([technique, tags]) => {
			tags.forEach((tag) => {
				expected[tag] = technique;
			});
		});
		const actualKeys = Object.keys(tagTechniques);
		const expectedKeys = Object.keys(expected);
		return (
			actualKeys.length === expectedKeys.length &&
			expectedKeys.every((tag) => tagTechniques[tag] === expected[tag])
		);
	});
	return named ?? "custom";
}

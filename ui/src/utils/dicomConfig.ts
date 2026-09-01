import {
	DICOM_OPTION_DEFAULTS,
	DICOM_TECHNIQUES,
	IDENTIFYING_TAGS,
	PIXEL_METHODS,
	PROFILE_TECHNIQUE_FOR,
	isSelectableTag,
	type DicomOptions,
	type DicomPipelineConfig,
	type DicomProfileName,
	type DicomTagAction,
	type DicomTechnique,
	type PixelMethod,
} from "@/types/dicomTypes";

/**
 * The half of the DICOM config the user can never influence.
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
 *   emit_uid_crosswalk  Must stay false. The original→remapped UID map is a
 *                       re-identification key for the whole study; publishing it
 *                       next to the output undoes the remap.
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
});

export class DicomConfigError extends Error {}

/** The largest shift that still keeps a study inside a plausible decade. */
const MAX_DATE_SHIFT_DAYS = 3650;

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
 * a user who put StudyInstanceUID in both Remove and Remap UIDs is entitled to
 * know only one of them is happening.
 *
 * Reachable because the DICOM page reuses the tabular technique panels, whose
 * getAvailableColumnsFor* helpers exclude tags by the tabular field list and so
 * have never heard of generalize / date_shift / uid_remap. Warning is the honest
 * fix here: teaching those shared helpers about DICOM-only fields would put
 * format-specific knowledge into the one place both formats depend on.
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

const asBool = (value: unknown, fallback: boolean): boolean =>
	typeof value === "boolean" ? value : fallback;

/** Coerce whatever is in the form back into known-good file-level options. */
export function readDicomOptions(raw: unknown): DicomOptions {
	const value = (raw ?? {}) as Partial<DicomOptions>;
	const shift = Number(value.date_shift_days);

	return {
		redact_burned_in_text: asBool(
			value.redact_burned_in_text,
			DICOM_OPTION_DEFAULTS.redact_burned_in_text
		),
		pixel_method: PIXEL_METHODS.includes(value.pixel_method as PixelMethod)
			? (value.pixel_method as PixelMethod)
			: DICOM_OPTION_DEFAULTS.pixel_method,
		verify_pixels: asBool(value.verify_pixels, DICOM_OPTION_DEFAULTS.verify_pixels),
		remove_private_tags: asBool(
			value.remove_private_tags,
			DICOM_OPTION_DEFAULTS.remove_private_tags
		),
		remove_curves_and_overlays: asBool(
			value.remove_curves_and_overlays,
			DICOM_OPTION_DEFAULTS.remove_curves_and_overlays
		),
		date_shift_days: Number.isInteger(shift) ? shift : DICOM_OPTION_DEFAULTS.date_shift_days,
	};
}

export function validateDicomConfig(
	tagTechniques: Record<string, DicomTechnique>,
	options: DicomOptions
): string | null {
	// Reject unknown values rather than forwarding them: the enclave would either
	// fail deep in the pipeline or silently fall back to a default the user did
	// not choose.
	if (!PIXEL_METHODS.includes(options.pixel_method)) {
		return `Invalid pixel redaction method "${options.pixel_method}". Expected one of ${PIXEL_METHODS.join(
			", "
		)}.`;
	}
	const unknown = Object.entries(tagTechniques).find(
		([, technique]) => !DICOM_TECHNIQUES.includes(technique)
	);
	if (unknown) {
		return `"${unknown[1]}" is not a DICOM technique (tag ${unknown[0]}).`;
	}

	const shifting = Object.values(tagTechniques).includes("date_shift");
	if (shifting) {
		if (!Number.isInteger(options.date_shift_days)) {
			return "Date shift must be a whole number of days.";
		}
		if (Math.abs(options.date_shift_days) > MAX_DATE_SHIFT_DAYS) {
			return `Date shift must be within ±${MAX_DATE_SHIFT_DAYS} days.`;
		}
		// A shift of zero is a no-op dressed as a transformation: the user asked
		// for dates to be shifted and would get the originals back, believing
		// otherwise.
		if (options.date_shift_days === 0) {
			return "A date shift of 0 days leaves every date unchanged. Choose a non-zero offset, or use remove or generalise on those tags.";
		}
	}
	return null;
}

/**
 * Warnings, not errors: choices that are legitimate but weaken the output, and
 * that the user should be told about before the run rather than after it.
 *
 * `presentTags` is what this file actually carries, so the unassigned-PHI
 * warning names tags the user can see rather than the whole standard.
 */
export function dicomConfigWarnings(
	tagTechniques: Record<string, DicomTechnique>,
	options: DicomOptions,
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
	const unassigned = presentTags.filter(
		(tag) => IDENTIFYING_TAGS.includes(tag) && !tagTechniques[tag]
	);
	if (unassigned.length > 0) {
		warnings.push(
			`${unassigned.length} identifying tag${unassigned.length === 1 ? "" : "s"} in this file ${
				unassigned.length === 1 ? "has" : "have"
			} no technique assigned and will be written through unchanged: ${unassigned.join(", ")}.`
		);
	}

	if (!options.redact_burned_in_text) {
		warnings.push(
			"Burned-in text redaction is off. Any PHI printed into the pixels — names, MRNs, dates on the image itself — will survive de-identification untouched."
		);
	}
	if (options.redact_burned_in_text && options.pixel_method === "blur") {
		warnings.push(
			"Blur is partially reversible on text. Use blackout where the burned-in text is the PHI you are removing."
		);
	}
	if (options.redact_burned_in_text && !options.verify_pixels) {
		warnings.push(
			"Pixel verification is off, so the run cannot report whether any burned-in text survived redaction."
		);
	}
	if (!options.remove_private_tags) {
		warnings.push(
			"Private tags are being kept. Vendor-private blocks routinely carry patient names and operator IDs that no standard profile knows to look for."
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
	datasetName: string
): DicomPipelineConfig {
	const tagTechniques = readTagTechniques(slice);
	const options = readDicomOptions(slice?.dicom_options);

	const problem = validateDicomConfig(tagTechniques, options);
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

	// The techniques actually in use, so the enclave can reject a config naming
	// one it does not implement instead of discovering it mid-file.
	const operations = [
		"dicom_deidentify",
		...Array.from(new Set(Object.values(tagTechniques))),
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
			// Only carried when it means something — a shift value sitting beside no
			// date_shift tag reads as a policy the enclave is ignoring.
			date_shift_days: Object.values(tagTechniques).includes("date_shift")
				? options.date_shift_days
				: 0,
			pixel: {
				redact_burned_in_text: options.redact_burned_in_text,
				method: options.pixel_method,
				// Verification only means anything if something was redacted.
				verify: options.redact_burned_in_text && options.verify_pixels,
			},
			remove_private_tags: options.remove_private_tags,
			remove_curves_and_overlays: options.remove_curves_and_overlays,
		},
	};
}

/**
 * Seed the technique fields from a named profile.
 *
 * Returns technique → tags for every tag in `presentTags` the profile has an
 * opinion about, so the caller can write them straight into the form. Tags the
 * file does not carry are not seeded — a config naming absent tags is noise the
 * user then has to read past.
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
		.filter((tag) => IDENTIFYING_TAGS.includes(tag))
		.forEach((tag) => {
			seeded[techniqueFor(tag)].push(tag);
		});

	return seeded;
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

import {
	DETECTION_THRESHOLDS,
	MASK_MODES,
	SKALD_IMAGE_DEFAULTS,
	type DetectionThreshold,
	type MaskMode,
	type SkaldImageFormState,
	type SkaldImagePipelineConfig,
} from "@/types/skaldImageTypes";

/**
 * The half of pipeline_config.json the user can never influence.
 *
 * Two of these are security boundaries rather than defaults, and the reasons are
 * worth stating where someone might be tempted to make them configurable:
 *
 *   temp_dir  Must stay under /tmp. Any path beneath /app/output would write
 *             un-redacted SOURCE images onto the volume that leaves the enclave —
 *             i.e. it would publish exactly the data this pipeline exists to
 *             remove.
 *   ocr       Must stay false. When true, the pipeline writes recognised plate
 *             text to a plaintext CSV on the output volume, so the plate numbers
 *             survive in readable form even though the pixels were redacted.
 *
 * Frozen so a caller cannot mutate the shared object between builds.
 */
export const FIXED_PIPELINE_CONFIG = Object.freeze({
	input_dir: "/app/data",
	output_dir: "/app/output",
	temp_dir: "/tmp/skald-image",
	weights: "app/sensitive_data_masking/license_plate_detector.pt",
	device: "cpu",
	ocr: false,
	ocr_langs: "en",
	imgsz: 640,
	ext: "jpg,jpeg,png,bmp,tif,tiff,webp",
	high_thresh: 500.0,
	low_thresh: 100.0,
});

export class SkaldImageConfigError extends Error {}

export function validateSkaldImageConfig(state: SkaldImageFormState): string | null {
	if (!state.classes || state.classes.length === 0) {
		return "No classes selected. At least one class must be redacted.";
	}
	// Reject unknown values rather than forwarding them: the enclave would either
	// fail deep in the pipeline or silently fall back to a default the user did
	// not choose.
	if (!MASK_MODES.includes(state.plate_method)) {
		return `Invalid redaction method "${state.plate_method}". Expected one of ${MASK_MODES.join(", ")}.`;
	}
	if (!DETECTION_THRESHOLDS.includes(state.conf)) {
		return `Invalid detection sensitivity "${state.conf}". Expected one of ${DETECTION_THRESHOLDS.join(", ")}.`;
	}
	return null;
}

/**
 * Build pipeline_config.json. Throws rather than emitting anything the enclave
 * would have to interpret or correct.
 */
export function buildSkaldImageConfig(
	state: SkaldImageFormState
): SkaldImagePipelineConfig {
	const problem = validateSkaldImageConfig(state);
	if (problem) throw new SkaldImageConfigError(problem);

	const selected = new Set(state.classes);

	return {
		...FIXED_PIPELINE_CONFIG,

		plate_mask: selected.has("license_plate"),
		human_mask: selected.has("person"),
		watermark_removal: selected.has("camera_watermark"),
		// Only the plate method is user-selectable; person and camera_watermark are
		// fixed by the model, so mask_mode carries the plate choice alone.
		mask_mode: state.plate_method,
		conf: state.conf,
		// The enclave takes one all-or-nothing EXIF flag, so "preserve_geo" is a
		// misnomer at this layer: it keeps the whole block, not just the GPS tags.
		// Narrowing it to geo alone needs a selective-retention field in the
		// pipeline contract that does not exist yet.
		exif_strip: state.metadata === "strip_all",
		resizing: state.geometry === "normalise",
	};
}

/** Coerce whatever is in the form back into a known-good state. */
export function readSkaldImageState(raw: unknown): SkaldImageFormState {
	const value = (raw ?? {}) as Partial<SkaldImageFormState>;
	const classes = Array.isArray(value.classes)
		? value.classes.filter((c) => SKALD_IMAGE_DEFAULTS.classes.includes(c))
		: SKALD_IMAGE_DEFAULTS.classes;

	return {
		classes,
		plate_method: MASK_MODES.includes(value.plate_method as MaskMode)
			? (value.plate_method as MaskMode)
			: SKALD_IMAGE_DEFAULTS.plate_method,
		conf: DETECTION_THRESHOLDS.includes(value.conf as DetectionThreshold)
			? (value.conf as DetectionThreshold)
			: SKALD_IMAGE_DEFAULTS.conf,
		metadata: value.metadata === "preserve_geo" ? "preserve_geo" : "strip_all",
		geometry: value.geometry === "normalise" ? "normalise" : "preserve",
	};
}

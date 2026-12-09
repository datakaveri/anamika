import {
	DETECTION_THRESHOLDS,
	HUMAN_MASK_MODES,
	MASK_MODES,
	SKALD_IMAGE_DEFAULTS,
	type DetectionThreshold,
	type HumanMaskMode,
	type MaskMode,
	type SkaldImageFormState,
	type SkaldImagePipelineConfig,
} from "@/types/skaldImageTypes";

/**
 * The half of pipeline_config.json the user can never influence.
 *
 * THE THREE DIRECTORIES ARE THE ENCLAVE'S, NOT THE PIPELINE REPO'S.
 *
 * The enclave mounts the decrypted upload at /app/data, collects results from
 * /app/output, and gives scratch space under /tmp — the same contract the
 * working DICOM flow uses (see FIXED_DICOM_CONFIG). The skald-image repo ships
 * a reference pipeline_config.json with relative dev-machine paths instead
 * (`app/sensitive_data_masking/img`, `app/output/img_output`,
 * `app/output/temp_img`). Those are the pipeline's own sample directories.
 * Copying them in here has already cost two failed runs:
 *
 *   temp_dir     rejected outright — "temp_dir must stay under /tmp"
 *   output_dir   accepted, then "expected exactly one redacted image in
 *                /tmp/tee_output, found 0" — the pipeline wrote where nothing
 *                was collecting
 *
 * so take a new field set from that reference config, but never its paths.
 * `weights` is the exception and is legitimately relative: the model file ships
 * inside the image, so it resolves against the app root.
 *
 * Two of these are security boundaries rather than defaults, and the reasons are
 * worth stating where someone might be tempted to make them configurable:
 *
 *   temp_dir  Must stay under /tmp. Any path beneath /app/output would write
 *             un-redacted SOURCE images onto the volume that leaves the enclave —
 *             i.e. it would publish exactly the data this pipeline exists to
 *             remove. The enclave enforces this and refuses the whole config.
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
	device: "auto",
	ext: "jpg,jpeg,png,bmp,tif,tiff,webp",
	human_blur_kernel: 51,
	human_dilation_size: 9,
	ocr: false,
	ocr_langs: "en",
	imgsz: 640,
	high_thresh: 500.0,
	low_thresh: 100.0,
	workers: 1,
	max_gpu_workers: 1,
	worker_start_method: "spawn",
	log_file: "",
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
	if (!HUMAN_MASK_MODES.includes(state.human_method)) {
		return `Invalid person redaction method "${state.human_method}". Expected one of ${HUMAN_MASK_MODES.join(", ")}.`;
	}
	if (!DETECTION_THRESHOLDS.includes(state.conf)) {
		return `Invalid detection sensitivity "${state.conf}". Expected one of ${DETECTION_THRESHOLDS.join(", ")}.`;
	}
	return null;
}

/**
 * Build pipeline_config.json. Throws rather than emitting anything the enclave
 * would have to interpret or correct.
 *
 * The keys are written in the order the enclave's reference config uses, so a
 * diff between the two reads as a value change and never as a reordering.
 */
export function buildSkaldImageConfig(
	state: SkaldImageFormState
): SkaldImagePipelineConfig {
	const problem = validateSkaldImageConfig(state);
	if (problem) throw new SkaldImageConfigError(problem);

	const selected = new Set(state.classes);

	return {
		input_dir: FIXED_PIPELINE_CONFIG.input_dir,
		output_dir: FIXED_PIPELINE_CONFIG.output_dir,
		temp_dir: FIXED_PIPELINE_CONFIG.temp_dir,
		weights: FIXED_PIPELINE_CONFIG.weights,
		device: FIXED_PIPELINE_CONFIG.device,
		ext: FIXED_PIPELINE_CONFIG.ext,

		// The enclave takes one all-or-nothing EXIF flag, so "preserve_geo" is a
		// misnomer at this layer: it keeps the whole block, not just the GPS tags.
		// Narrowing it to geo alone needs a selective-retention field in the
		// pipeline contract that does not exist yet.
		exif_strip: state.metadata !== "preserve_geo",
		// keep_gps: everything but the position is removed, the position stays. Absent otherwise (default: strip).
		...(state.metadata === "keep_gps" ? { strip_gps: false } : {}),
		watermark_removal: selected.has("camera_watermark"),

		human_mask: selected.has("person"),
		human_mask_mode: state.human_method,
		human_blur_kernel: FIXED_PIPELINE_CONFIG.human_blur_kernel,
		human_dilation_size: FIXED_PIPELINE_CONFIG.human_dilation_size,

		plate_mask: selected.has("license_plate"),
		// mask_mode is the plate method alone — the person masker reads
		// human_mask_mode and camera_watermark has no mode of its own.
		mask_mode: state.plate_method,

		ocr: FIXED_PIPELINE_CONFIG.ocr,
		ocr_langs: FIXED_PIPELINE_CONFIG.ocr_langs,
		conf: state.conf,
		imgsz: FIXED_PIPELINE_CONFIG.imgsz,
		resizing: state.geometry === "normalise",
		high_thresh: FIXED_PIPELINE_CONFIG.high_thresh,
		low_thresh: FIXED_PIPELINE_CONFIG.low_thresh,

		workers: FIXED_PIPELINE_CONFIG.workers,
		max_gpu_workers: FIXED_PIPELINE_CONFIG.max_gpu_workers,
		worker_start_method: FIXED_PIPELINE_CONFIG.worker_start_method,
		log_file: FIXED_PIPELINE_CONFIG.log_file,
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
		human_method: HUMAN_MASK_MODES.includes(value.human_method as HumanMaskMode)
			? (value.human_method as HumanMaskMode)
			: SKALD_IMAGE_DEFAULTS.human_method,
		conf: DETECTION_THRESHOLDS.includes(value.conf as DetectionThreshold)
			? (value.conf as DetectionThreshold)
			: SKALD_IMAGE_DEFAULTS.conf,
		metadata: value.metadata === "preserve_geo" || value.metadata === "keep_gps" ? value.metadata : "strip_all",
		geometry: value.geometry === "normalise" ? "normalise" : "preserve",
	};
}

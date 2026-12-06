/**
 * SPIDEr image de-identification (skald-image) configuration.
 *
 * Class names are literal snake_case identifiers and are part of the enclave
 * contract — they are not display strings and must not be prettified.
 */

export const REDACTION_CLASSES = ["license_plate", "person", "camera_watermark"] as const;
export type RedactionClass = (typeof REDACTION_CLASSES)[number];

/** Emitted `mask_mode` values. "blackout" is the UI label; the enclave takes "black". */
export const MASK_MODES = ["black", "blur", "pixelate"] as const;
export type MaskMode = (typeof MASK_MODES)[number];

/**
 * Emitted `human_mask_mode` values. Narrower than MASK_MODES: the human masker
 * has no pixelate path, and "blackout"/"greyout" are UI labels for "black"/"grey".
 */
export const HUMAN_MASK_MODES = ["blur", "black", "grey"] as const;
export type HumanMaskMode = (typeof HUMAN_MASK_MODES)[number];

export const DETECTION_THRESHOLDS = [0.05, 0.15, 0.25] as const;
export type DetectionThreshold = (typeof DETECTION_THRESHOLDS)[number];

/** keep_gps: drop the whole EXIF block except the GPS position (Anamika Ray images only: sends strip_gps:false). */
export type MetadataPolicy = "strip_all" | "preserve_geo" | "keep_gps";
export type OutputGeometry = "preserve" | "normalise";

/** The shape held in the form while the user is configuring. */
export interface SkaldImageFormState {
	classes: RedactionClass[];
	/** license_plate and person are user-selectable; camera_watermark is fixed. */
	plate_method: MaskMode;
	human_method: HumanMaskMode;
	conf: DetectionThreshold;
	metadata: MetadataPolicy;
	geometry: OutputGeometry;
}

export const SKALD_IMAGE_DEFAULTS: SkaldImageFormState = {
	classes: [...REDACTION_CLASSES],
	plate_method: "black",
	human_method: "blur",
	conf: 0.15,
	metadata: "strip_all",
	geometry: "preserve",
};

/** Methods fixed by the model rather than chosen by the user. */
export const FIXED_METHOD_BY_CLASS: Partial<Record<RedactionClass, string>> = {
	camera_watermark: "inpaint",
};

/** What the enclave receives. The fixed half is not user-, URL-, or API-settable. */
export interface SkaldImagePipelineConfig {
	input_dir: string;
	output_dir: string;
	temp_dir: string;
	weights: string;
	device: string;
	ext: string;

	exif_strip: boolean;
	/** Only present for keep_gps: false keeps the GPS position when exif_strip is true. */
	strip_gps?: boolean;
	watermark_removal: boolean;

	human_mask: boolean;
	human_mask_mode: HumanMaskMode;
	human_blur_kernel: number;
	human_dilation_size: number;

	plate_mask: boolean;
	mask_mode: MaskMode;

	ocr: boolean;
	ocr_langs: string;
	conf: number;
	imgsz: number;
	resizing: boolean;
	high_thresh: number;
	low_thresh: number;

	workers: number;
	max_gpu_workers: number;
	worker_start_method: string;
	log_file: string;
}

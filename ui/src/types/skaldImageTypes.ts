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

export const DETECTION_THRESHOLDS = [0.05, 0.15, 0.25] as const;
export type DetectionThreshold = (typeof DETECTION_THRESHOLDS)[number];

export type MetadataPolicy = "strip_all" | "preserve_geo";
export type OutputGeometry = "preserve" | "normalise";

/** The shape held in the form while the user is configuring. */
export interface SkaldImageFormState {
	classes: RedactionClass[];
	/** Only license_plate is user-selectable; the others are fixed by the model. */
	plate_method: MaskMode;
	conf: DetectionThreshold;
	metadata: MetadataPolicy;
	geometry: OutputGeometry;
}

export const SKALD_IMAGE_DEFAULTS: SkaldImageFormState = {
	classes: [...REDACTION_CLASSES],
	plate_method: "black",
	conf: 0.15,
	metadata: "strip_all",
	geometry: "preserve",
};

/** Methods fixed by the model rather than chosen by the user. */
export const FIXED_METHOD_BY_CLASS: Partial<Record<RedactionClass, string>> = {
	person: "blur",
	camera_watermark: "inpaint",
};

/** What the enclave receives. The fixed half is not user-, URL-, or API-settable. */
export interface SkaldImagePipelineConfig {
	input_dir: string;
	output_dir: string;
	temp_dir: string;
	weights: string;
	device: string;
	ocr: boolean;
	ocr_langs: string;
	imgsz: number;
	ext: string;
	high_thresh: number;
	low_thresh: number;

	plate_mask: boolean;
	human_mask: boolean;
	watermark_removal: boolean;
	mask_mode: MaskMode;
	conf: number;
	exif_strip: boolean;
	resizing: boolean;
}

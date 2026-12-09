import { describe, it, expect } from "bun:test";
import {
	buildSkaldImageConfig,
	readSkaldImageState,
	SkaldImageConfigError,
	validateSkaldImageConfig,
} from "./skaldImageConfig";
import {
	HUMAN_MASK_MODES,
	SKALD_IMAGE_DEFAULTS,
	type SkaldImageFormState,
} from "@/types/skaldImageTypes";

const state = (over: Partial<SkaldImageFormState> = {}): SkaldImageFormState => ({
	...SKALD_IMAGE_DEFAULTS,
	...over,
});

describe("buildSkaldImageConfig", () => {
	/**
	 * The enclave's reference pipeline_config.json, with the one deliberate
	 * deviation called out at temp_dir below. Pinned as a whole object rather
	 * than key-by-key so a field the enclave later stops reading — or one the UI
	 * silently drops — fails here instead of at run time.
	 */
	it("emits the full enclave config for the defaults", () => {
		expect(buildSkaldImageConfig(state())).toEqual({
			// The enclave's directories, not the reference config's relative ones —
			// see the note on FIXED_PIPELINE_CONFIG. Both deviations cost a failed
			// run: temp_dir was rejected, output_dir collected nothing.
			input_dir: "/app/data",
			output_dir: "/app/output",
			temp_dir: "/tmp/skald-image",
			weights: "app/sensitive_data_masking/license_plate_detector.pt",
			device: "auto",
			ext: "jpg,jpeg,png,bmp,tif,tiff,webp",
			exif_strip: true,
			watermark_removal: true,
			human_mask: true,
			human_mask_mode: "blur",
			human_blur_kernel: 51,
			human_dilation_size: 9,
			plate_mask: true,
			mask_mode: "black",
			ocr: false,
			ocr_langs: "en",
			conf: 0.15,
			imgsz: 640,
			resizing: false,
			high_thresh: 500.0,
			low_thresh: 100.0,
			workers: 1,
			max_gpu_workers: 1,
			worker_start_method: "spawn",
			log_file: "",
		});
	});

	it("keep_gps drops the EXIF block but asks to keep the position; the others send no strip_gps", () => {
		const keep = buildSkaldImageConfig(state({ metadata: "keep_gps" }));
		expect(keep.exif_strip).toBe(true);
		expect(keep.strip_gps).toBe(false);
		expect("strip_gps" in buildSkaldImageConfig(state())).toBe(false);
		expect(buildSkaldImageConfig(state({ metadata: "preserve_geo" })).exif_strip).toBe(false);
		expect(readSkaldImageState({ metadata: "keep_gps" }).metadata).toBe("keep_gps");
	});

	it("emits the keys in the reference order", () => {
		// JSON.stringify follows insertion order, so this is what the enclave sees.
		expect(Object.keys(buildSkaldImageConfig(state()))).toEqual([
			"input_dir",
			"output_dir",
			"temp_dir",
			"weights",
			"device",
			"ext",
			"exif_strip",
			"watermark_removal",
			"human_mask",
			"human_mask_mode",
			"human_blur_kernel",
			"human_dilation_size",
			"plate_mask",
			"mask_mode",
			"ocr",
			"ocr_langs",
			"conf",
			"imgsz",
			"resizing",
			"high_thresh",
			"low_thresh",
			"workers",
			"max_gpu_workers",
			"worker_start_method",
			"log_file",
		]);
	});

	for (const mode of HUMAN_MASK_MODES) {
		it(`carries human_method ${mode} through as human_mask_mode`, () => {
			expect(buildSkaldImageConfig(state({ human_method: mode }))).toMatchObject({
				human_mask_mode: mode,
			});
		});
	}

	it("keeps the person and plate methods on separate keys", () => {
		// One selection must never leak into the other's masker.
		expect(
			buildSkaldImageConfig(state({ plate_method: "pixelate", human_method: "grey" }))
		).toMatchObject({ mask_mode: "pixelate", human_mask_mode: "grey" });
	});

	it("sets human_mask false when person is deselected but keeps the mode", () => {
		// The mode is still emitted because the enclave schema requires the key;
		// human_mask false is what actually turns the masker off.
		expect(
			buildSkaldImageConfig(state({ classes: ["license_plate"], human_method: "black" }))
		).toMatchObject({ human_mask: false, human_mask_mode: "black" });
	});

	it("keeps the three directories on the enclave's paths", () => {
		// Regression guard for the reference config's relative dev-machine paths,
		// which broke two runs. temp_dir is also a security boundary the enclave
		// enforces: an output-volume temp_dir would carry un-redacted source
		// images out with the results, so it refuses the config outright.
		const config = buildSkaldImageConfig(state());
		expect(config.input_dir).toBe("/app/data");
		expect(config.output_dir).toBe("/app/output");
		expect(config.temp_dir).toStartWith("/tmp/");
	});

	it("never emits ocr true", () => {
		// Security boundary: ocr writes recognised plate text to a plaintext CSV
		// on the volume that leaves the enclave.
		expect(buildSkaldImageConfig(state()).ocr).toBe(false);
	});

	it("throws rather than forwarding an unknown human_method", () => {
		const bad = state({ human_method: "pixelate" as never });
		expect(() => buildSkaldImageConfig(bad)).toThrow(SkaldImageConfigError);
		expect(validateSkaldImageConfig(bad)).toContain("pixelate");
	});
});

describe("readSkaldImageState", () => {
	it("defaults human_method to blur when absent", () => {
		// Forms saved before human_mask_mode existed have no such field.
		expect(readSkaldImageState({ classes: ["person"] }).human_method).toBe("blur");
	});

	it("rejects a plate-only mode for human_method", () => {
		expect(readSkaldImageState({ human_method: "pixelate" }).human_method).toBe("blur");
	});

	for (const mode of HUMAN_MASK_MODES) {
		it(`preserves a valid human_method ${mode}`, () => {
			expect(readSkaldImageState({ human_method: mode }).human_method).toBe(mode);
		});
	}
});

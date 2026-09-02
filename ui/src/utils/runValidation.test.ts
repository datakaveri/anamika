import { describe, it, expect } from "bun:test";
import { getRunBlockers } from "./runValidation";

const ids = (values: any, format?: string) =>
	getRunBlockers(values, format).map((b) => b.id);

/** A configured SKALD run with both parameters filled in. */
const validSkald = {
	data_type: "medical",
	operations: ["suppress", "SKALD"],
	medical: {
		pass: "no_bounds",
		k_anonymize: { k: 10 },
		suppression_limit: 0.01,
	},
};

describe("getRunBlockers", () => {
	it("passes a fully configured run", () => {
		expect(getRunBlockers(validSkald)).toEqual([]);
	});

	it("blocks when no technique is configured", () => {
		expect(ids({ data_type: "medical", operations: [] })).toEqual(["no-technique"]);
		expect(ids({ data_type: "medical" })).toEqual(["no-technique"]);
	});

	it("does not count the dp flow marker as a configured technique", () => {
		// "dp" names the flow, not a technique — but a dp run is validated
		// elsewhere, so it must not be blocked here either.
		expect(ids({ data_type: "medical", operations: ["dp"] })).toEqual([]);
	});

	it("blocks a blank k", () => {
		for (const k of [undefined, null, ""]) {
			const values = { ...validSkald, medical: { ...validSkald.medical, k_anonymize: { k } } };
			expect(ids(values)).toContain("k-missing");
		}
	});

	it("blocks a blank suppression limit", () => {
		for (const sl of [undefined, null, ""]) {
			const values = { ...validSkald, medical: { ...validSkald.medical, suppression_limit: sl } };
			expect(ids(values)).toContain("suppression-limit-missing");
		}
	});

	it("accepts a suppression limit of 0", () => {
		// 0 is a deliberate setting ("accept no suppression"), not an empty field.
		const values = { ...validSkald, medical: { ...validSkald.medical, suppression_limit: 0 } };
		expect(getRunBlockers(values)).toEqual([]);
	});

	it("blocks out-of-range values", () => {
		expect(
			ids({ ...validSkald, medical: { ...validSkald.medical, k_anonymize: { k: 0 } } })
		).toContain("k-missing");
		expect(
			ids({ ...validSkald, medical: { ...validSkald.medical, suppression_limit: 1.5 } })
		).toContain("suppression-limit-missing");
	});

	it("reports both parameters when both are blank", () => {
		const values = {
			...validSkald,
			medical: { pass: "no_bounds", k_anonymize: {}, suppression_limit: undefined },
		};
		expect(ids(values)).toEqual(["k-missing", "suppression-limit-missing"]);
	});

	it("does not require k or suppression limit during SKALD pass 1", () => {
		// Pass 1 is the run that CHOOSES them; SKALD hides both inputs until it
		// returns. Requiring them here would block the run that fills them in.
		const values = {
			...validSkald,
			medical: { pass: "pass1", k_anonymize: {}, suppression_limit: undefined },
		};
		expect(getRunBlockers(values)).toEqual([]);
	});

	it("requires them again for pass 2", () => {
		const values = {
			...validSkald,
			medical: { pass: "pass2", k_anonymize: {}, suppression_limit: undefined },
		};
		expect(ids(values)).toEqual(["k-missing", "suppression-limit-missing"]);
	});

	it("applies to the ARX flow too", () => {
		const values = {
			data_type: "medical",
			operations: ["k_anonymize"],
			medical: { k_anonymize: {}, suppression_limit: undefined },
		};
		expect(ids(values)).toEqual(["k-missing", "suppression-limit-missing"]);
	});

	it("ignores k for a run with no k-anonymisation technique", () => {
		// A suppress/masking-only run (and the DICOM flow) never sets k.
		expect(getRunBlockers({ data_type: "medical", operations: ["suppress"], medical: {} })).toEqual([]);
	});

	describe("image de-identification", () => {
		// The exact prefilled config from the traffic-plate flow: `operations` is
		// empty by design, so the tabular "nothing configured" rule must not fire.
		const imageValues = {
			operations: [],
			data_type: "traffic_plate_closeup",
			traffic_plate_closeup: {
				insensitive_columns: ["file", "size"],
				skald_image: {
					classes: ["license_plate", "person", "camera_watermark"],
					plate_method: "black",
					conf: 0.15,
					metadata: "strip_all",
					geometry: "preserve",
				},
			},
		};

		it("passes a prefilled image config despite empty operations", () => {
			expect(getRunBlockers(imageValues, "image")).toEqual([]);
		});

		it("still blocks the same config when the format is not image", () => {
			// Guards the routing itself: without the format the old rule applies.
			expect(ids(imageValues)).toEqual(["no-technique"]);
		});

		it("blocks when every redaction class is deselected", () => {
			const values = {
				...imageValues,
				traffic_plate_closeup: {
					...imageValues.traffic_plate_closeup,
					skald_image: { ...imageValues.traffic_plate_closeup.skald_image, classes: [] },
				},
			};
			expect(ids(values, "image")).toEqual(["image-config-invalid"]);
		});

		it("does not flash a blocker before skald_image is seeded", () => {
			// SkaldImage seeds defaults in an effect, so Summary's first render sees
			// no skald_image at all. readSkaldImageState falls back to the defaults,
			// which are valid — a warning here would appear and vanish on load.
			const values = { operations: [], data_type: "traffic_plate_closeup" };
			expect(getRunBlockers(values, "image")).toEqual([]);
		});

		it("never asks an image run for k", () => {
			expect(ids({ ...imageValues, operations: [] }, "image")).not.toContain("k-missing");
		});
	});

	it("survives empty and malformed input", () => {
		expect(ids(null)).toEqual(["no-technique"]);
		expect(ids(undefined)).toEqual(["no-technique"]);
		expect(ids({ operations: "not-an-array" })).toEqual(["no-technique"]);
		expect(getRunBlockers({ operations: ["SKALD"] })).toEqual([]); // no data_type yet
	});
});

import { describe, it, expect } from "bun:test";
import { buildNestedSample, hasNestedValues, NestedSampleError } from "./nestedJson";

const asFile = (text: string, name = "complaints.json") =>
	new File([text], name, { type: "application/json" });

const complaint = (i: number) => ({
	id: `c-${i}`,
	district_details: { name: "Hisar", code: "6" },
	citizen_documents_details: [{ id: `d-${i}`, document: "https://x/a.jpg" }],
	is_major: false,
});

describe("hasNestedValues", () => {
	it("is true for an object value", () => {
		expect(hasNestedValues([{ id: 1, district_details: { name: "Hisar" } }])).toBe(true);
	});

	it("is true for an array value", () => {
		expect(hasNestedValues([{ id: 1, docs: [] }])).toBe(true);
	});

	it("is true when only a later record is nested", () => {
		// Records are not uniform; a null-everywhere first record is common.
		expect(hasNestedValues([{ a: null }, { a: { b: 1 } }])).toBe(true);
	});

	it("is false for flat records, including nulls", () => {
		expect(hasNestedValues([{ id: 1, name: null, ok: false, n: 2.5 }])).toBe(false);
	});

	it("is false for nothing", () => {
		expect(hasNestedValues([])).toBe(false);
		expect(hasNestedValues(undefined)).toBe(false);
	});
});

describe("buildNestedSample", () => {
	it("sends a file that fits whole, untouched", async () => {
		const file = asFile(JSON.stringify([complaint(1)]));
		const sample = await buildNestedSample(file, 1024 * 1024, 10);
		expect(sample.sampled).toBe(false);
		expect(sample.file).toBe(file);
	});

	it("renames a file without a .json extension", async () => {
		const sample = await buildNestedSample(asFile("[]", "export.txt"), 1024, 10);
		expect(sample.file.name).toBe("export.json");
	});

	it("cuts a large top-level array to its first records, still nested", async () => {
		const text = JSON.stringify(Array.from({ length: 500 }, (_, i) => complaint(i)));
		const sample = await buildNestedSample(asFile(text), 8 * 1024, 20);

		expect(sample.sampled).toBe(true);
		expect(sample.records).toBe(20);
		const parsed = JSON.parse(await sample.file.text());
		expect(parsed).toHaveLength(20);
		// The whole point: objects stay objects, not "[object Object]".
		expect(parsed[0].district_details).toEqual({ name: "Hisar", code: "6" });
		expect(parsed[0].citizen_documents_details[0].id).toBe("d-0");
	});

	it("refuses to cut a large top-level object, whose paths a cut would change", async () => {
		const text = JSON.stringify({
			meta: { source: "x" },
			items: Array.from({ length: 500 }, (_, i) => complaint(i)),
		});
		await expect(buildNestedSample(asFile(text), 8 * 1024, 20)).rejects.toBeInstanceOf(
			NestedSampleError
		);
	});
});

import {
	buildNestedSkaldConfig,
	currentNestedActions,
	leafPaths,
	nestedResultToForm,
	valuesAtPath,
} from "./nestedJson";
import { fieldKey } from "./fieldKey";
import { transformMaskingForConfig } from "@/components/pages/KAnonymization/SKALD/transform";

describe("leafPaths", () => {
	it("uses the service's path syntax, nulls included, empty containers excluded", () => {
		const doc = [complaint(1), { ...complaint(2), assignee: null, tags: [] }];
		expect(leafPaths(doc)).toEqual([
			"[].id",
			"[].district_details.name",
			"[].district_details.code",
			"[].citizen_documents_details[].id",
			"[].citizen_documents_details[].document",
			"[].is_major",
			"[].assignee",
		]);
	});

	it("has no [] prefix for a top-level object", () => {
		expect(leafPaths({ case_id: "x", pages: [{ n: 1 }] })).toEqual(["case_id", "pages[].n"]);
	});
});

describe("valuesAtPath", () => {
	const rows = [complaint(1), complaint(2)] as Record<string, unknown>[];
	it("walks objects and lists", () => {
		expect(valuesAtPath(rows, "[].district_details.name")).toEqual(["Hisar", "Hisar"]);
		expect(valuesAtPath(rows, "[].citizen_documents_details[].id")).toEqual(["d-1", "d-2"]);
	});
	it("reads a plain column directly", () => {
		expect(valuesAtPath(rows, "id")).toEqual(["c-1", "c-2"]);
	});
});

describe("nestedResultToForm → buildNestedSkaldConfig", () => {
	const review = [
		{ path: "[].id", action: "hashing_with_salt", matched_by: "[].id" },
		{ path: "[].citizen_details.phone", action: "suppress", matched_by: "**.phone" },
		{ path: "[].current_road_details.name", action: "keep", matched_by: "[].current_road_details.name" },
		{ path: "[].created", action: "qi_constraints", matched_by: "[].created", params: { precision: "year" } },
		{ path: "[].citizen_details.age", action: "size", matched_by: "[].citizen_details.age", params: { width: 10 } },
		{
			path: "[].internal_id",
			action: "masking",
			matched_by: "[].internal_id",
			params: { masking_char: "#", characters_to_mask: [1, 2] },
		},
		{ path: "[].secret", action: "encrypt", matched_by: "[].secret", params: { format_preserving: true } },
		{ path: "[].closing_remark", action: "suppress", matched_by: "<default>" },
	];

	const allPaths = [...review.map((r) => r.path), "[].never_suggested"];

	it("puts each path in the technique that decided it", () => {
		const seed = nestedResultToForm(review, fieldKey);
		expect(seed.operations).toEqual(["suppress", "hashing_with_salt", "masking", "encrypt"]);
		// The service's default is removal: on this page an unassigned field is
		// released, so the default has to become an explicit suppression. Date
		// coarsening and age banding are not in the application, so those
		// suggestions are suppressed too.
		expect(seed.slice.suppress).toEqual([
			"[].citizen_details.phone",
			"[].created",
			"[].citizen_details.age",
			"[].closing_remark",
		]);
		// A kept field carries no technique, like an insensitive CSV column.
		expect(JSON.stringify(seed.slice)).not.toContain("current_road_details");
		expect((seed.slice.masking_params as any)[fieldKey("[].internal_id")]).toEqual({
			masking_char: "#",
			characters_to_mask: [1, 2],
		});
	});

	it("round-trips to a nested_json config of exact paths", () => {
		const seed = nestedResultToForm(review, fieldKey);
		const values = { data_type: "complaints", operations: seed.operations, complaints: seed.slice };
		const config = buildNestedSkaldConfig(values, fieldKey, transformMaskingForConfig as any, allPaths) as any;
		const s = config.complaints;
		expect(config.data_type).toBe("complaints");
		expect(s).toMatchObject({
			nested_json: true,
			input_path: "data",
			output_path: "complaints",
			default_action: "suppress",
			// Everything no technique names is released, which SKALD's nested
			// mode only does for paths listed under keep.
			keep: ["[].current_road_details.name", "[].never_suggested"],
			suppress: ["[].citizen_details.phone", "[].created", "[].citizen_details.age", "[].closing_remark"],
			hashing_with_salt: ["[].id"],
			encrypt: [{ "[].secret": { format_preserving: true } }],
		});
		expect(s.masking[0]).toMatchObject({ column: "[].internal_id", masking_char: "#", characters_to_mask: [1, 2] });
		// Tabular keys SKALD refuses in nested mode never appear, and neither do
		// the date/age techniques the application does not offer.
		for (const k of ["quasi_identifiers", "k_anonymize", "qi_constraints", "size"]) {
			expect(Object.keys(s)).not.toContain(k);
		}
	});

	it("releases the fields of a technique the user removed", () => {
		const seed = nestedResultToForm(review, fieldKey);
		const ops = seed.operations.filter((o) => o !== "hashing_with_salt");
		const config = buildNestedSkaldConfig(
			{ data_type: "c", operations: ops, c: seed.slice },
			fieldKey,
			transformMaskingForConfig as any,
			allPaths
		) as any;
		expect(config.c.hashing_with_salt).toBeUndefined();
		expect(config.c.keep).toContain("[].id");
	});

	it("never lists a path twice", () => {
		const seed = nestedResultToForm(review, fieldKey);
		const config = buildNestedSkaldConfig(
			{ data_type: "c", operations: seed.operations, c: seed.slice },
			fieldKey,
			transformMaskingForConfig as any,
			allPaths
		) as any;
		const s = config.c;
		const listed = [
			...s.keep,
			...s.suppress,
			...s.hashing_with_salt,
			...s.masking.map((m: any) => m.column),
			...s.encrypt.map((e: any) => Object.keys(e)[0]),
		];
		expect(new Set(listed).size).toBe(listed.length);
		expect(new Set(listed)).toEqual(new Set(allPaths));
	});

	it("reports what the form currently does to each path", () => {
		const seed = nestedResultToForm(review, fieldKey);
		const now = currentNestedActions(seed.slice, seed.operations);
		expect(now["[].citizen_details.phone"]).toBe("suppress");
		expect(now["[].current_road_details.name"]).toBeUndefined();
	});
});

import { nestedConfigTechniques, nestedOutputProblem, nestedSection } from "./nestedJson";

describe("nested output helpers", () => {
	it("reads every technique back out of a submitted config", () => {
		const seed = nestedResultToForm(
			[
				{ path: "[].id", action: "hashing_with_salt", matched_by: "[].id" },
				{ path: "[].created", action: "qi_constraints", matched_by: "[].created", params: { precision: "month" } },
				{ path: "[].internal_id", action: "masking", matched_by: "x", params: { characters_to_mask: [1] } },
			],
			fieldKey
		);
		const config = buildNestedSkaldConfig(
			{ data_type: "c", operations: seed.operations, c: seed.slice },
			fieldKey,
			transformMaskingForConfig as any,
			["[].id", "[].created", "[].internal_id", "[].status"]
		);
		const section = nestedSection(config)!;
		expect(nestedConfigTechniques(section)).toEqual({
			"[].id": "hashing_with_salt",
			"[].created": "suppress",
			"[].internal_id": "masking",
			"[].status": "keep",
		});
	});

	it("is not a nested config for a tabular one", () => {
		expect(nestedSection({ data_type: "d", d: { suppress: ["a"] } })).toBeNull();
	});

	it("recognises the hash salt returned in place of the documents", () => {
		const before = [complaint(1)] as Record<string, unknown>[];
		expect(nestedOutputProblem(before, [{ hash_salt: "ab12" }])).toBe("key-material");
		expect(nestedOutputProblem(before, [{ something: 1 }])).toBe("unrelated");
		expect(nestedOutputProblem(before, [{ id: "x", is_major: true }])).toBeNull();
	});
});

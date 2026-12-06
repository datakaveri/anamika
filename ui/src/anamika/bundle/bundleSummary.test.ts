import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describeJobOutcome, describeOutcome, parseSummary, validateSummary } from "./bundleSummary";
import kanon from "./fixtures/bundle-summary.kanon-rows.json";
import dicom from "./fixtures/bundle-summary.dicom-partial.json";
import bad from "./fixtures/bundle-summary.failed-file-without-code.json";

const LIVE = "/home/kailash/Downloads/anamika-compute/anamika-control-plane/contracts/examples";

describe("bundle-summary contract", () => {
	test("vendored valid examples parse; the invalid one is refused", () => {
		expect(validateSummary(kanon)).toEqual([]);
		expect(validateSummary(dicom)).toEqual([]);
		expect(validateSummary(bad).length).toBeGreaterThan(0);
		expect(parseSummary(JSON.stringify(kanon), "a3f9c2d17e04").k).toBe(5);
		expect(() => parseSummary(JSON.stringify(kanon), "other-job")).toThrow("another job");
		expect(() => parseSummary("{", "x")).toThrow("not valid JSON");
	});
	test("every example in the live control-plane checkout agrees, when present", () => {
		if (!existsSync(LIVE)) return;
		for (const f of readdirSync(`${LIVE}/valid`).filter((n) => n.startsWith("bundle-summary"))) {
			expect(validateSummary(JSON.parse(readFileSync(`${LIVE}/valid/${f}`, "utf8"))), f).toEqual([]);
		}
		for (const f of readdirSync(`${LIVE}/invalid`).filter((n) => n.startsWith("bundle-summary"))) {
			expect(validateSummary(JSON.parse(readFileSync(`${LIVE}/invalid/${f}`, "utf8"))).length, f).toBeGreaterThan(0);
		}
	});
	test("schema rules: ok file needs part/bytes/sha256; rows must not carry files; unknown field refused", () => {
		const base = { summary_version: 1, job_id: "job-abc123", kind: "files", part_count: 1 };
		expect(validateSummary({ ...base, files: [{ path: "a", ok: true }] }).length).toBeGreaterThan(0);
		expect(validateSummary({ ...base, kind: "rows", tables: [], files: [] }).length).toBeGreaterThan(0);
		expect(validateSummary({ ...base, files: [], nope: 1 })).toContain("unknown field nope");
	});
	test("every outcome code has a readable message", () => {
		for (const c of ["INVALID_INPUT", "PARTIAL_FAILURE", "ALL_FAILED", "KEY_UNAVAILABLE", "MANIFEST_INVALID", "PARTS_MISMATCH", "JOB_FAILED", "GENERALIZATION_FAILED"]) {
			expect(describeOutcome(c)).not.toContain(c);
			expect(describeOutcome(c).length).toBeGreaterThan(10);
		}
		expect(describeOutcome("WEIRD_CODE")).toContain("WEIRD_CODE");
		expect(describeOutcome(null)).toBe(describeOutcome("JOB_FAILED"));
	});
	describe("describeJobOutcome", () => {
		const manifest = (k: number, rows: number[], app = "kanon") => ({
			application: app,
			config: { data_type: "tabular", tabular: { k_anonymize: { k }, suppression_limit: 0.1, quasi_identifiers: { numerical: [{ column: "Age" }, { column: "PINCode" }], categorical: [{ column: "BloodGroup" }] } } },
			tables: [{ parts: rows.map((r) => ({ rows: r })) }],
		});
		test("names k, the quasi-identifiers, the limit and the rows, and says when rows < k", () => {
			const t = describeJobOutcome("GENERALIZATION_FAILED", manifest(100, [6, 4]));
			expect(t).toContain("k=100 could not be met on 10 rows");
			expect(t).toContain("Age, PINCode, BloodGroup");
			expect(t).toContain("10% of records suppressed");
			expect(t).toContain("fewer rows than k");
			expect(describeJobOutcome("GENERALIZATION_FAILED", manifest(5, [3000]))).not.toContain("fewer rows than k");
		});
		test("INVALID_INPUT keeps the validation wording and adds the k explanation", () => {
			const t = describeJobOutcome("INVALID_INPUT", manifest(10, [30]));
			expect(t.startsWith("The data or its configuration failed validation.")).toBe(true);
			expect(t).toContain("k=10 could not be met on 30 rows");
		});
		test("falls back to the generic text without a usable manifest or for other codes and apps", () => {
			expect(describeJobOutcome("INVALID_INPUT")).toBe(describeOutcome("INVALID_INPUT"));
			expect(describeJobOutcome("INVALID_INPUT", manifest(10, [30], "fhir_bundle"))).toBe(describeOutcome("INVALID_INPUT"));
			expect(describeJobOutcome("KEY_UNAVAILABLE", manifest(10, [30]))).toBe(describeOutcome("KEY_UNAVAILABLE"));
			expect(describeJobOutcome("INVALID_INPUT", { application: "kanon", config: { data_type: "tabular", tabular: {} } })).toBe(describeOutcome("INVALID_INPUT"));
		});
	});
});

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describeOutcome, parseSummary, validateSummary } from "./bundleSummary";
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
		for (const c of ["INVALID_INPUT", "PARTIAL_FAILURE", "ALL_FAILED", "KEY_UNAVAILABLE", "MANIFEST_INVALID", "PARTS_MISMATCH", "JOB_FAILED"]) {
			expect(describeOutcome(c)).not.toContain(c);
			expect(describeOutcome(c).length).toBeGreaterThan(10);
		}
		expect(describeOutcome("WEIRD_CODE")).toContain("WEIRD_CODE");
		expect(describeOutcome(null)).toBe(describeOutcome("JOB_FAILED"));
	});
});

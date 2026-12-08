import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SKALD_SECTION_KEYS, stripUiOnlySkaldKeys, unknownSkaldKeys } from "./skaldConfigKeys";

describe("stripUiOnlySkaldKeys", () => {
	it("drops the generalize mirror (the 2026-11-25 CONFIG_UNKNOWN_KEY failures) and folded *_params", () => {
		// healthcare_standard sample, as Summary has it after the masking / encrypt transforms
		const section: Record<string, unknown> = {
			k_anonymize: { k: 100 },
			suppression_limit: 0.1,
			pass: "no_bounds",
			quasi_identifiers: { categorical: [{ column: "BloodGroup" }], numerical: [] },
			generalize: ["Age", "BloodGroup", "PINCode"],
			suppress: ["Name"],
			encrypt: [{ Email: { format_preserving: false } }],
			encrypt_params: { Email: { format_preserving: false } },
			masking: [{ column: "DateOfBirth" }],
			masking_params: { DateOfBirth: { masking_char: "*" } },
			size: { Age: 2 },
		};
		expect(stripUiOnlySkaldKeys(section).sort()).toEqual(["encrypt_params", "generalize", "masking_params"]);
		expect(unknownSkaldKeys(section)).toEqual([]);
		expect(section.quasi_identifiers).toBeDefined();
	});

	it("keeps the ARX fields only for the ARX technique", () => {
		const s1: Record<string, unknown> = { levels: {}, width: {}, sensitive_column: "x", allow_record_suppression: true };
		expect(stripUiOnlySkaldKeys(s1, true)).toEqual([]);
		expect(Object.keys(s1).length).toBe(4);
		const s2 = { ...s1 };
		expect(stripUiOnlySkaldKeys(s2, false).sort()).toEqual(["allow_record_suppression", "levels", "sensitive_column", "width"]);
	});

	it("never removes a key SKALD reads", () => {
		const section: Record<string, unknown> = Object.fromEntries([...SKALD_SECTION_KEYS].map((k) => [k, 1]));
		expect(stripUiOnlySkaldKeys(section)).toEqual([]);
	});
});

describe("unknownSkaldKeys", () => {
	it("reports what SKALD would refuse, and accepts comments", () => {
		expect(unknownSkaldKeys({ suppres: ["x"], k_anonymity: 5, _note: "kept", enable_l_diversity: true })).toEqual([
			"suppres",
			"k_anonymity",
			"enable_l_diversity",
		]);
		expect(unknownSkaldKeys({ fhir_bundle: true, _fhir_levels: {}, output_names: "pseudonym" })).toEqual([]);
		expect(unknownSkaldKeys(undefined)).toEqual([]);
	});
});

// SKALD's own list, when the repo is on this machine: the UI's copy must not drift.
const BOOTSTRAP = join(homedir(), "k-anonymisation", "SKALD", "src", "pipeline", "bootstrap.rs");
describe.skipIf(!existsSync(BOOTSTRAP))("SKALD source", () => {
	it("SKALD_SECTION_KEYS equals KNOWN_SECTION_KEYS in bootstrap.rs", () => {
		const rs = readFileSync(BOOTSTRAP, "utf8");
		const start = rs.indexOf("const KNOWN_SECTION_KEYS");
		const block = rs.slice(start, rs.indexOf("];", start));
		const known = new Set([...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]));
		expect([...SKALD_SECTION_KEYS].sort()).toEqual([...known].sort());
	});
});

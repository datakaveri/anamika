import { describe, expect, it } from "bun:test";
import { FHIR_BLOCKS, FHIR_SHEET_ROWS } from "./fhirLevels.generated";
import { FHIR_PATH_MAP } from "./fhirPathMap";
import {
	DEFAULT_FHIR_SELECTION,
	buildFhirSkaldConfig,
	bundleResourceCounts,
	detectFhirBundleFile,
	fhirSection,
	isFhirBundle,
	resolveFhir,
	type FhirSelection,
} from "./fhirConfig";

const sel = (patch: Partial<FhirSelection> = {}): FhirSelection => ({ ...DEFAULT_FHIR_SELECTION, ...patch });
const section = (s: FhirSelection) => buildFhirSkaldConfig({ dataType: "nha_fhir", selection: s }).nha_fhir as Record<string, any>;
const row = (s: FhirSelection, id: string) => resolveFhir(s).rows.find((r) => r.row.id === id)!;
/** The Observation code-rule block, whether code_rules is an object or a list of blocks. */
const obsCodes = (sec: Record<string, any>) => (Array.isArray(sec.code_rules) ? sec.code_rules[0] : sec.code_rules);

describe("sheet ↔ path map", () => {
	it("gives every sheet row a path-map entry, and every entry a sheet row", () => {
		const ids = new Set(FHIR_SHEET_ROWS.map((r) => r.id));
		expect(FHIR_SHEET_ROWS.filter((r) => !FHIR_PATH_MAP[r.id]).map((r) => r.id)).toEqual([]);
		expect(Object.keys(FHIR_PATH_MAP).filter((id) => !ids.has(id))).toEqual([]);
	});

	it("reads every row from the nine block tabs (the 2026-11-25 sheet folded the New rules tab into them)", () => {
		expect(FHIR_BLOCKS.map((b) => b.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
		expect(FHIR_SHEET_ROWS.length).toBe(258);
		expect(FHIR_SHEET_ROWS.filter((r) => r.source === "new_rules")).toEqual([]);
		// former New rules rows, now in their blocks with the same techniques
		expect(FHIR_SHEET_ROWS.find((r) => r.id === "1.art-number-naco-reveals-hiv")!.levels).toEqual(["suppress", "suppress", "suppress"]);
		expect(FHIR_SHEET_ROWS.find((r) => r.id === "1.organ-donor")!.levels).toEqual(["keep", "suppress", "suppress"]);
		expect(FHIR_SHEET_ROWS.find((r) => r.id === "4.organization-affiliation-identifiers-and-telecom")!.levels).toEqual(["keep", "keep", "keep"]);
		// rows the 2026-11-25 sheet added
		expect(FHIR_SHEET_ROWS.find((r) => r.id === "1.person-record-identifiers")!.levels).toEqual(["hash", "hash", "suppress"]);
		expect(FHIR_SHEET_ROWS.find((r) => r.id === "9.binary-files")!.levels).toEqual(["suppress", "suppress", "suppress"]);
	});

	it("follows the sheet's rule that protection never decreases from Level 1 to 3", () => {
		const rank = { keep: 0, free_text: 0, mask: 1, hash: 1, suppress: 2 } as const;
		const down = FHIR_SHEET_ROWS.filter((r) => rank[r.levels[1]] < rank[r.levels[0]] || rank[r.levels[2]] < rank[r.levels[1]]);
		expect(down.map((r) => r.id)).toEqual([]);
	});

	it("uses no regex lookaround (SKALD's Rust regex has none) and no bare-segment array paths", () => {
		const cfg = JSON.stringify(section(sel({ level: 1, overrides: { "1.phone-mobile-email": "mask" } })));
		expect(cfg).not.toMatch(/\(\?[=!<]/);
		// "Patient.identifier.value" never matches an array in SKALD; targets must say [] or **.
		for (const e of Object.values(FHIR_PATH_MAP)) for (const t of e.targets) expect(t.glob).not.toMatch(/^Patient\.(identifier|telecom|name|address)\.(value|system|text|city)$/);
	});
});

describe("buildFhirSkaldConfig", () => {
	it("builds a fhir_bundle section SKALD accepts: known keys only, default suppress", () => {
		const s = section(sel());
		expect(s.fhir_bundle).toBe(true);
		expect(s.default_action).toBe("suppress");
		expect(s.input_path).toBe("data");
		const known = new Set([
			"fhir_bundle", "dry_run", "input_path", "output_path", "output_directory", "default_action", "keep", "suppress",
			"hashing_with_salt", "free_text", "masking", "code_rules", "propagation", "hash_strip_prefixes",
			"drop_resources", "output_names", "free_text_anonymization",
		]);
		// SKALD refuses unknown keys; "_" keys are comments.
		expect(Object.keys(s).filter((k) => !known.has(k) && !k.startsWith("_"))).toEqual([]);
		expect(s.keep).toContain("Bundle.type");
		expect(fhirSection(buildFhirSkaldConfig({ dataType: "x", selection: sel() }))).not.toBeNull();
	});

	it("gives each identifier row its own predicate: the ART number no longer suppresses Aadhaar (SKALD 4.1)", () => {
		const s = section(sel({ level: 1 }));
		expect(s.suppress).toContain('Patient.identifier[system~"*naco*"|"*art-number*"|"*art_number*"].**');
		expect(s.hashing_with_salt).toContain('Patient.identifier[system~"*uidai*"|"*aadhaar*"|"*aadhar*"].**.value');
		expect(s.hashing_with_salt).toContain('Patient.identifier[type.coding.code="MR"].**.value');
		// Identifiers no predicate matches: "Other ID documents", hash at Level 1.
		expect(s.hashing_with_salt).toContain("Patient.identifier.**.value");
		expect(s.keep).toContain('Patient.identifier[system~"*uidai*"|"*aadhaar*"|"*aadhar*"].**.system');
		const aadhaar = row(sel({ level: 1 }), "1.aadhaar-number");
		expect(aadhaar.effective).toBe("hash");
		expect(aadhaar.forcedBy).toEqual([]);
		expect(s.propagation.from).toContain('Patient.identifier[system~"*uidai*"|"*aadhaar*"|"*aadhar*"].**.value');
	});

	it("still gives a target that rows truly share the safest technique", () => {
		// Bed (keep at Level 1) and Ward (suppress) both name Location.name.
		const bed = row(sel({ level: 1 }), "4.bed-and-room-number");
		expect(bed.chosen).toBe("keep");
		expect(bed.effective).toBe("suppress");
		expect(bed.forcedBy).toEqual(["4.ward-and-department"]);
	});

	it("keeps or drops Patient extensions by URL", () => {
		const l1 = section(sel({ level: 1 }));
		expect(l1.keep).toContain('Patient.extension[url="http://hl7.org/fhir/StructureDefinition/patient-cadavericDonor"].**');
		expect(l1.keep).toContain('Patient.extension[url~"*income*"|"*bpl*"|"*apl*"].**');
		expect(section(sel({ level: 2 })).suppress).toContain('Patient.extension[url~"*income*"|"*bpl*"|"*apl*"].**');
	});

	it("drops genetic resources whole, and scopes sensitive-diagnosis codes to Condition and friends", () => {
		const l2 = section(sel({ level: 2 }));
		expect(l2.drop_resources).toContain("MolecularSequence");
		expect(l2.drop_resources).toContain('DiagnosticReport[category.coding="http://terminology.hl7.org/CodeSystem/v2-0074|GE"]');
		expect(l2.drop_resources).toContain('Specimen[type.coding.code="DNA"|"RNA"]');
		expect(l2.drop_resources).toContain("Media");
		const blocks = l2.code_rules as any[];
		const conditions = blocks.find((b) => b.resources?.join() === "Condition,DiagnosticReport,ServiceRequest");
		expect(conditions.suppress).toContain("*hiv*");
		// Sensitive diagnoses are keep at Level 1: listed as keep, nothing dropped.
		const l1 = (section(sel({ level: 1 })).code_rules as any[]).find((b) => b.resources?.includes("DiagnosticReport"));
		expect(l1.keep).toContain("*hiv*");
		expect(l1.suppress ?? []).not.toContain("*hiv*");
	});

	it("removes every reference and fullUrl only where the references row says suppress", () => {
		expect(section(sel({ level: 3 })).suppress).toEqual(expect.arrayContaining(["**.reference", "Bundle.entry[].fullUrl"]));
		expect(section(sel({ level: 2 })).suppress).not.toContain("**.reference");
	});

	it("names outputs by pseudonym unless the user turns it off", () => {
		expect(section(sel()).output_names).toBe("pseudonym");
		expect(section(sel({ pseudonymNames: false })).output_names).toBeUndefined();
	});

	it("masks telecom as phone-last-4 / email-domain with a pattern that always matches", () => {
		const s = section(sel({ overrides: { "1.phone-mobile-email": "mask" } }));
		const m = s.masking.find((e: any) => e.column === "Patient.telecom.**.value");
		expect(m.regex_patterns[0].mask_groups).toEqual({ "1": "full", "3": "full" });
		const re = new RegExp(m.regex_patterns[0].regex);
		for (const v of ["9876543210", "a.b@example.com", "x"]) expect(re.test(v)).toBe(true);
		expect(s.keep).toContain("Patient.telecom.**.use");
	});

	it("coarsens dates to year-month at Level 2 and to the year at Level 3", () => {
		const at = (level: 1 | 2 | 3) => section(sel({ level })).masking.find((e: any) => e.column === "Encounter.period.**");
		expect(at(2).characters_to_mask).toEqual([9, 10, 12, 13, 15, 16, 18, 19]);
		expect(at(3).characters_to_mask).toEqual([6, 7, 9, 10, 12, 13, 15, 16, 18, 19]);
		// Date of birth: mask at Level 1 keeps the year.
		expect(section(sel({ level: 1 })).masking.find((e: any) => e.column === "Patient.birthDate").characters_to_mask[0]).toBe(6);
	});

	it("masks a PIN code by position, keeping the first three digits", () => {
		const m = section(sel({ level: 2 })).masking.find((e: any) => e.column === "Patient.address[].postalCode");
		expect(m.characters_to_mask.slice(0, 3)).toEqual([4, 5, 6]);
	});

	it("suppresses free text unless the user releases it", () => {
		expect(section(sel({ level: 1 })).suppress).toContain("Condition.note[].text");
		expect(row(sel({ level: 1 }), "2.condition-notes").effective).toBe("suppress");
		const released = section(sel({ level: 1, freeText: "release" }));
		expect(released.free_text).toContain("Condition.note[].text");
		expect(obsCodes(released).free_text).toContain("complaints");
		// No skald-fta block unless the enclave runs its FHIR mode.
		expect(released.free_text_anonymization).toBeUndefined();
	});

	it("asks skald-fta to clean exactly the released free-text paths when NER is available", () => {
		const opts = { dataType: "nha_fhir", nerFreeText: true };
		const on = buildFhirSkaldConfig({ ...opts, selection: sel({ level: 1, freeText: "release" }) }).nha_fhir as any;
		expect(on.free_text_anonymization.enabled).toBe(true);
		expect(on.free_text_anonymization.paths).toEqual(on.free_text);
		// SKALD requires columns whenever the block is enabled; skald-fta ignores them for FHIR.
		expect(on.free_text_anonymization.columns).toEqual(on.free_text);
		expect(on.free_text_anonymization.staged_input_path).toBeUndefined();
		// Free text left suppressed: no block at all.
		const off = buildFhirSkaldConfig({ ...opts, selection: sel({ level: 1 }) }).nha_fhir as any;
		expect(off.free_text_anonymization).toBeUndefined();
	});

	it("turns NHA field names into code rules, masking where the row masks (SKALD 4.1)", () => {
		const l1 = obsCodes(section(sel({ level: 1 })));
		expect(l1.hashing_with_salt).toContain("aadhaar_number");
		expect(l1.suppress).toContain("patient_mobile");
		// DOB is mask at Level 1: the Observation's value is masked to the year.
		const dob = l1.masking.find((m: any) => m.code === "date_of_birth");
		expect(dob.characters_to_mask.slice(0, 2)).toEqual([6, 7]);
		expect(dob.column).toBeUndefined();
		expect(obsCodes(section(sel({ level: 3 }))).suppress).toContain("aadhaar_number");
	});

	it("never feeds a released path to the propagation sweep (a kept value would suppress itself)", () => {
		const l1 = section(sel({ level: 1 }));
		expect(l1.keep).toContain("Patient.address[].city");
		expect(l1.propagation.from).not.toContain("Patient.address[].city");
		expect(section(sel({ level: 2 })).propagation.from).toContain("Patient.address[].city");
	});

	it("applies a block's own level over the page level", () => {
		const r = row(sel({ level: 1, blockLevels: { 1: 3 } }), "1.district");
		expect(r.level).toBe(3);
		expect(r.effective).toBe("suppress");
		expect(row(sel({ level: 1, blockLevels: { 1: 3 } }), "2.condition-dates").effective).toBe("keep");
	});

	it("marks rows SKALD can't apply as fixed, and ignores overrides on them", () => {
		expect(row(sel(), "2.converter-source-fact-identifiers").effective).toBe("fixed");
		expect(row(sel({ overrides: { "2.converter-source-fact-identifiers": "keep" } }), "2.converter-source-fact-identifiers").chosen).toBe("suppress");
		// Since SKALD 4.1 every other row reaches something.
		expect(resolveFhir(sel()).rows.filter((r) => r.effective === "not_applied").map((r) => r.row.id)).toEqual([]);
	});
});

describe("FHIR detection", () => {
	const bundle = { resourceType: "Bundle", type: "collection", entry: [{ resource: { resourceType: "Patient" } }, { resource: { resourceType: "Observation" } }, { resource: { resourceType: "Observation" } }] };

	it("recognises a top-level Bundle only", () => {
		expect(isFhirBundle(bundle)).toBe(true);
		expect(isFhirBundle({ resourceType: "Patient" })).toBe(false);
		expect(isFhirBundle([bundle])).toBe(false);
		expect(bundleResourceCounts(bundle)).toEqual({ Patient: 1, Observation: 2 });
	});

	it("reads the file, not the preview", async () => {
		expect(await detectFhirBundleFile(new Blob([JSON.stringify(bundle)]))).toBe(true);
		expect(await detectFhirBundleFile(new Blob([JSON.stringify([{ a: 1 }])]))).toBe(false);
		expect(await detectFhirBundleFile(new Blob(["not json"]))).toBe(false);
	});
});

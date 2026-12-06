import { describe, expect, test } from "bun:test";
import { dataTypeFor, originOf, outputLayout, protectedColumns, wizardApplication, wizardConfig, wizardNeedsNer, wizardUsesAo } from "./wizardJob";
import { prepareWizardInput, splitJsonDocuments } from "../prep/wizardInput";
import { buildManifest, planBundle } from "../prep/bundlePrep";
import { pickerKey, toChoices } from "../registry/keyChoices";
import { validateManifest } from "../bundle/manifest";
import * as XLSX from "xlsx";

const skald = { data_type: "healthcare", healthcare: { hashing_with_salt: ["regno"], encrypt: [{ ssn: { format_preserving: true } }, { dob: { format_preserving: false } }], tokenization: [{ column: "phone", prefix: "TK-", digits: 8 }] } };

describe("which application", () => {
	test("DP, DICOM and image win by what the wizard holds; FHIR and nested by the config; everything else is SKALD", () => {
		expect(wizardApplication({ values: { operations: ["dp"] }, formValues: {}, format: "csv" })).toBe("dp");
		expect(wizardApplication({ values: {}, formValues: {}, format: "dicom" })).toBe("skald_dicom");
		expect(wizardApplication({ values: {}, formValues: {}, format: "image" })).toBe("skald_image");
		expect(wizardApplication({ values: {}, formValues: { data_type: "x", x: { fhir_bundle: true } }, format: "json" })).toBe("fhir_bundle");
		expect(wizardApplication({ values: {}, formValues: { data_type: "x", x: { nested_json: true } }, format: "json" })).toBe("nested_json");
		expect(wizardApplication({ values: { operations: ["SKALD"] }, formValues: skald, format: "csv" })).toBe("kanon");
	});
	test("with the AO env unset the wizard never uses the AO path, whatever the data", () => {
		const s = { values: {}, formValues: skald, format: "csv" as const };
		expect(wizardUsesAo(s, true, "", [])).toBe(false);
		expect(wizardUsesAo(s, true, "https://ao", [])).toBe(false); // URL alone changes nothing
		expect(wizardUsesAo(s, true, "", ["kanon"])).toBe(false);
		expect(wizardUsesAo(s, true, "https://ao", ["kanon"])).toBe(true);
		expect(wizardUsesAo(s, false, "https://ao", ["kanon"])).toBe(false); // a cloud-URL source keeps the standard path
		expect(wizardUsesAo({ ...s, values: { operations: ["dp"] } }, true, "https://ao", ["kanon"])).toBe(false); // dp is not switched on
		expect(wizardUsesAo({ ...s, values: { operations: ["dp"] } }, true, "https://ao", ["dp", "kanon"])).toBe(false); // dp is deferred even when listed
	});
	test("a config that needs free-text NER keeps the standard path unless NER is on for the AO", () => {
		const ner = { values: {}, formValues: { data_type: "x", x: { free_text_anonymization: { enabled: true } } }, format: "csv" as const };
		expect(wizardUsesAo(ner, true, "https://ao", ["kanon"], false)).toBe(false);
		expect(wizardUsesAo(ner, true, "https://ao", ["kanon"], true)).toBe(true);
		const noNer = { values: {}, formValues: { data_type: "x", x: { free_text_anonymization: { enabled: false } } }, format: "csv" as const };
		expect(wizardUsesAo(noNer, true, "https://ao", ["kanon"], false)).toBe(true);
	});
	test("data types", () => {
		expect(dataTypeFor("fhir_bundle", "json")).toBe("fhir");
		expect(dataTypeFor("kanon", "excel")).toBe("xlsx");
		expect(dataTypeFor("kanon", "csv")).toBe("csv");
	});
});

describe("config", () => {
	test("SKALD/DP/nested/FHIR send the merged config unchanged, as the middleware path does", () => {
		expect(wizardConfig("kanon", { values: {}, formValues: skald, format: "csv" })).toBe(skald as any);
		expect(() => wizardConfig("kanon", { values: {}, formValues: null, format: "csv" })).toThrow("not ready");
	});
});

describe("protected columns come from the wizard's own technique choices", () => {
	test("hashing -> hmac_salt, encryption -> aes_key, FPE -> fpe_key, tokenisation -> vault_key", () => {
		expect(protectedColumns(skald).map((c) => [c.column, c.kind])).toEqual([
			["regno", "hmac_salt"], ["ssn", "fpe_key"], ["dob", "aes_key"], ["phone", "vault_key"],
		]);
	});
	test("plain string lists work too (the form's own shape before Summary reshapes them)", () => {
		expect(protectedColumns({ data_type: "d", d: { encrypt: ["a"], tokenization: ["b"] } }).map((c) => c.kind)).toEqual(["aes_key", "vault_key"]);
	});
	test("a joined multi-sheet run places a column in the first sheet that has it", () => {
		const tables = [{ name: "Patients", header: ["id", "regno"] }, { name: "Visits", header: ["id", "ward"] }];
		const cols = protectedColumns({ data_type: "d", d: { hashing_with_salt: ["regno", "ward", "ghost"] } }, tables);
		expect(cols.map((c) => c.table)).toEqual(["Patients", "Visits", undefined]);
	});
	test("FHIR: one hmac_salt per hashing-rule path and per code:<glob>; resource id and output name stay per job", () => {
		const cols = protectedColumns({ data_type: "f", f: { fhir_bundle: true, output_names: "pseudonym", hashing_with_salt: ["Claim.identifier[].value", "Patient.id"],
			code_rules: [{ hashing_with_salt: ["8310-5", "29463-7"], keep: ["x"] }, { resources: ["Condition"], keep: ["y"] }] } });
		expect(cols.map((c) => [c.column, c.kind, c.table])).toEqual([
			["Claim.identifier[].value", "hmac_salt", undefined], ["Patient.id", "hmac_salt", undefined],
			["code:8310-5", "hmac_salt", undefined], ["code:29463-7", "hmac_salt", undefined],
		]);
		expect(protectedColumns({ data_type: "f", f: { fhir_bundle: true, code_rules: { hashing_with_salt: ["a"] } } }).map((c) => c.column)).toEqual(["code:a"]);
		const { choices } = toChoices(cols, { [pickerKey(cols[1])]: { mode: "saved", keyId: "k1" } });
		expect(choices[1]).toMatchObject({ column: "Patient.id", mode: "saved", keyId: "k1" });
	});
	test("nested JSON: one hash_salt for all hashed paths, an AES/FPE key per encrypt path pattern", () => {
		const cols = protectedColumns({ data_type: "n", n: { nested_json: true, hashing_with_salt: ["a.b", "c[].d"], encrypt: [{ "p.q": { format_preserving: false } }, { "r[].s": { format_preserving: true } }] } }, [
			{ name: "x", header: ["a"] }, { name: "y", header: ["a"] },
		]);
		expect(cols.map((c) => [c.column, c.kind, c.table])).toEqual([["hash_salt", "hmac_salt", undefined], ["p.q", "aes_key", undefined], ["r[].s", "fpe_key", undefined]]);
		expect(protectedColumns({ data_type: "n", n: { nested_json: true, encrypt: ["p"] } }).map((c) => c.column)).toEqual(["p"]);
	});
	test("joined workbook: <table>/<column> of the merged column's origin (join key -> left sheet, note_y -> right sheet)", () => {
		const tables = [{ name: "patients", header: ["id", "regno", "note"] }, { name: "visits", header: ["id", "ward", "note"] }];
		const joins = [{ left: "patients", right: "visits", on: ["id"], how: "outer" }];
		const cols = protectedColumns({ data_type: "d", d: { sheet_joins: joins, hashing_with_salt: ["id", "note_x", "note_y", "ward"], encrypt: ["regno"] } }, tables);
		expect(cols.map((c) => `${c.table}/${c.column}`)).toEqual(["patients/id", "patients/note", "visits/note", "visits/ward", "patients/regno"]);
		expect(originOf("note", tables, joins)).toEqual({ table: "patients", column: "note" });
		expect(originOf("x", [tables[0]])).toEqual({ column: "x" });
	});
	test("a joined run's choices land in the manifest with exactly those table/column names", async () => {
		const tables = [{ name: "patients", header: ["id", "note"] }, { name: "visits", header: ["id", "note"] }];
		const cols = protectedColumns({ data_type: "d", d: { sheet_joins: [{ left: "patients", right: "visits", on: ["id"] }], hashing_with_salt: ["note_y"] } }, tables);
		const { choices } = toChoices(cols, { [pickerKey(cols[0])]: { mode: "saved", keyId: "k" } });
		expect(choices).toEqual([{ column: "note", table: "visits", kind: "hmac_salt", mode: "saved", keyId: "k" }]);
	});
	test("the picker's choice reaches the choices that go to the manifest", () => {
		const cols = protectedColumns(skald);
		const { choices } = toChoices(cols, { [`\u0000regno`]: { mode: "saved", keyId: "kid-1" } });
		expect(choices[0]).toMatchObject({ column: "regno", kind: "hmac_salt", mode: "saved", keyId: "kid-1" });
		expect(choices.slice(1).every((c) => c.mode === "job")).toBe(true);
	});
});

describe("what gets uploaded", () => {
	test("a multi-sheet workbook is one table per sheet, so sheet_joins name real tables", async () => {
		const wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["id", "regno"], [1, "r1"], [2, "r2"]]), "Patients");
		XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["id", "ward"], [1, "A"]]), "Visits");
		const file = new File([XLSX.write(wb, { type: "array", bookType: "xlsx" })], "hospital.xlsx");
		const input = await prepareWizardInput({ app: "kanon", format: "excel", file });
		expect(input.kind === "rows" && input.tables.map((t) => t.name)).toEqual(["Patients", "Visits"]);
		const plan = await planBundle(input);
		const config = { data_type: "d", d: { sheet_joins: [{ left: "Patients", right: "Visits", on: ["id"], how: "outer" }], restore_sheets: true } };
		const m = buildManifest(plan, { jobId: "job-abc123", application: "kanon", config });
		expect(validateManifest(m)).toEqual([]);
		expect(m.tables!.map((t) => t.name)).toEqual(m.config.d ? ["Patients", "Visits"] : []);
		expect(m.source_format).toBe("xlsx");
		expect((m.config as any).d.sheet_joins[0]).toMatchObject({ left: "Patients", right: "Visits" });
	});
	test("nested JSON: an array file becomes one part per document; one document stays one file", async () => {
		const arr = new File([JSON.stringify([{ a: 1 }, { a: 2 }, { a: 3 }])], "visits.json");
		const split = await prepareWizardInput({ app: "nested_json", format: "json", file: arr });
		expect(split.kind === "files" && split.files.map((f) => f.path)).toEqual(["visits/doc-00000.json", "visits/doc-00001.json", "visits/doc-00002.json"]);
		const plan = await planBundle(split);
		expect(plan.partCount).toBe(3);
		const m = buildManifest(plan, { jobId: "job-abc123", application: "nested_json", config: {} });
		expect(validateManifest(m)).toEqual([]);
		const one = await prepareWizardInput({ app: "nested_json", format: "json", file: new File(['{"a":1}'], "one.json") });
		expect(one.kind === "files" && one.files.map((f) => f.path)).toEqual(["one.json"]);
		const nd = new File(['{"a":1}\n{"a":2}\n'], "n.ndjson");
		expect((await prepareWizardInput({ app: "nested_json", format: "json", file: nd })).kind === "files").toBe(true);
		await expect(prepareWizardInput({ app: "nested_json", format: "json", file: new File(["not json"], "bad.json") })).rejects.toThrow("not valid JSON");
		expect(splitJsonDocuments("   ")).toBeNull();
	});
	test("FHIR: the Bundle file is one part, kind files", async () => {
		const f = new File(['{"resourceType":"Bundle","entry":[]}'], "case.json", { type: "application/json" });
		const input = await prepareWizardInput({ app: "fhir_bundle", format: "json", file: f });
		expect(input.kind === "files" && input.files).toHaveLength(1);
		expect(input.kind === "files" && input.files[0].path).toBe("case.json");
	});
	test("a folder of CSV/Excel files is rows, one table per file and one per sheet, never files", async () => {
		const wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["id"], [1]]), "A");
		XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["id"], [2]]), "B");
		const entries = [
			{ path: "wards/north.csv", file: new File(["id,x\n1,2\n"], "north.csv") },
			{ path: "wards/south.csv", file: new File(["id,x\n3,4\n"], "south.csv") },
			{ path: "wards/book.xlsx", file: new File([XLSX.write(wb, { type: "array", bookType: "xlsx" })], "book.xlsx") },
		];
		const csvOnly = await prepareWizardInput({ app: "kanon", format: "csv", folder: true, folderEntries: entries.slice(0, 2) });
		expect(csvOnly.kind).toBe("rows");
		expect(csvOnly.kind === "rows" && csvOnly.tables.map((t) => t.name)).toEqual(["wards_north", "wards_south"]);
		const mixed = await prepareWizardInput({ app: "kanon", format: "excel", folder: true, folderEntries: entries });
		expect(mixed.kind === "rows" && mixed.tables.map((t) => t.name)).toEqual(["wards_north", "wards_south", "wards_book.A", "wards_book.B"]);
		expect(mixed.sourceFormat).toBe("xlsx");
		const m = buildManifest(await planBundle(mixed), { jobId: "job-abc123", application: "kanon", config: {} });
		expect(validateManifest(m)).toEqual([]);
		expect(m.kind).toBe("rows");
		await expect(prepareWizardInput({ app: "kanon", format: "csv", folder: true, folderEntries: [{ path: "a/notes.pdf", file: new File(["x"], "notes.pdf") }] })).rejects.toThrow("cannot mix");
	});
	test("a folder keeps every file's relative path; DICOM/image single files are one part", async () => {
		const entries = [{ path: "ct/1.dcm", file: new File([new Uint8Array([1])], "1.dcm") }, { path: "ct/2.dcm", file: new File([new Uint8Array([2])], "2.dcm") }];
		const folder = await prepareWizardInput({ app: "skald_dicom", format: "dicom", folderEntries: entries });
		expect(folder.kind === "files" && folder.files.map((f) => f.path)).toEqual(["ct/1.dcm", "ct/2.dcm"]);
		const single = await prepareWizardInput({ app: "skald_image", format: "image", file: new File([new Uint8Array([9])], "x.png") });
		expect(single.kind === "files" && single.sourceFormat).toBe("image");
		await expect(prepareWizardInput({ app: "kanon", format: "csv" })).rejects.toThrow("no longer available");
	});
	test("result layout by what was sent", () => {
		expect(outputLayout("skald_dicom", true)).toBe("zip");
		expect(outputLayout("nested_json", false)).toBe("json-array");
		expect(outputLayout("skald_image", false)).toBe("single");
	});
});

describe("NER is asked for on the config the VM reads", () => {
	test("kanon free text", () => {
		expect(wizardNeedsNer({ formValues: { data_type: "csv", csv: { free_text_anonymization: { enabled: true } } } })).toBe(true);
		expect(wizardNeedsNer({ formValues: { data_type: "csv", csv: { free_text_anonymization: { enabled: false } } } })).toBe(false);
	});
	test("DICOM shared NER: a free-text tag or pixel text", () => {
		const tag = { data_type: "dicom", dicom_deidentify: { tag_actions: { "0008,1030": { action: "free_text_anonymization" } } } };
		const pixel = { data_type: "dicom", dicom_deidentify: { tag_actions: {}, shared_ner: { pixel_text: true } } };
		const plain = { data_type: "dicom", dicom_deidentify: { tag_actions: { "0010,0010": { action: "hashing" } } } };
		expect(wizardNeedsNer({ formValues: tag })).toBe(true);
		expect(wizardNeedsNer({ formValues: pixel })).toBe(true);
		expect(wizardNeedsNer({ formValues: plain })).toBe(false);
	});
});

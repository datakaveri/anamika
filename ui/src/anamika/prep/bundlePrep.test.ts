import { describe, expect, test } from "bun:test";
import { CsvParser, detectDelimiter, limitsFor, scanTable, serializeRow, splitTable } from "./csvStream";
import { buildManifest, planBundle, sealBundle, type PrepInput, type SealedObject } from "./bundlePrep";
import { aad, deriveBundleKeys, openObject, partName, sha256Hex } from "../bundle/bundleCrypto";
import { validateManifest } from "../bundle/manifest";
import { csvTablesToWorkbook, safeSheetNames, workbookToCsvTables } from "./excel";
import * as XLSX from "xlsx";

const parse = (s: string, d = ",") => {
	const rows: string[][] = [];
	const p = new CsvParser(d, (r) => void rows.push(r));
	p.push(s);
	p.end();
	return rows;
};

describe("CSV parser", () => {
	test("quoted newlines, escaped quotes, CRLF, BOM-free", () => {
		expect(parse('a,b\r\n"x\ny","he said ""hi"""\r\n')).toEqual([["a", "b"], ["x\ny", 'he said "hi"']]);
	});
	test("chunk boundaries inside quotes, escapes and CRLF give the same rows", () => {
		const text = 'h1,h2\n"a ""q"" b\nc",2\r\nlast,"z"\r\n';
		const whole = parse(text);
		for (let cut = 1; cut < text.length; cut++) {
			const rows: string[][] = [];
			const p = new CsvParser(",", (r) => void rows.push(r));
			p.push(text.slice(0, cut));
			p.push(text.slice(cut));
			p.end();
			expect(rows).toEqual(whole);
		}
	});
	test("blank lines skipped, empty quoted field kept, unbalanced quote rejected", () => {
		expect(parse('a,b\n\n"",c\n')).toEqual([["a", "b"], ["", "c"]]);
		expect(() => parse('a,"b\n')).toThrow("unbalanced");
	});
	test("delimiter detection and re-serialisation", () => {
		expect(detectDelimiter("a;b;c\n1,2")).toBe(";");
		expect(parse("a;b\n1;2\n", ";")).toEqual([["a", "b"], ["1", "2"]]);
		expect(serializeRow(["a,b", 'q"', "plain", ""])).toBe('"a,b","q""",plain,\n');
	});
});

function makeCsv(n: number): string {
	let s = "id,note\n";
	for (let i = 0; i < n; i++) s += `${i},"line ${i}\nsecond ""quoted"" line"\n`;
	return s;
}

describe("splitting", () => {
	test("at least min(8, rows) parts, cut at row boundaries, every row once", async () => {
		const blob = new Blob([makeCsv(100)]);
		const scan = await scanTable(blob);
		expect(scan.rows).toBe(100);
		const parts: { rows: number; bytes: Uint8Array }[] = [];
		for await (const p of splitTable(blob, scan, limitsFor(scan))) parts.push(p);
		expect(parts.length).toBeGreaterThanOrEqual(8);
		expect(parts.reduce((a, p) => a + p.rows, 0)).toBe(100);
		const joined = parts.map((p) => new TextDecoder().decode(p.bytes)).join("");
		expect(parse(joined).length).toBe(100);
		for (const p of parts) expect(new TextDecoder().decode(p.bytes).endsWith("\n")).toBe(true);
	});
	test("3 rows -> 3 parts; header-only table -> one empty part", async () => {
		const b3 = new Blob([makeCsv(3)]);
		const s3 = await scanTable(b3);
		const out: number[] = [];
		for await (const p of splitTable(b3, s3)) out.push(p.rows);
		expect(out).toEqual([1, 1, 1]);
		const e = new Blob(["a,b\n"]);
		const es = await scanTable(e);
		const eo: number[] = [];
		for await (const p of splitTable(e, es)) eo.push(p.rows);
		expect(eo).toEqual([0]);
	});
});

describe("plan, manifest, seal", () => {
	test("rows: manifest validates, parts open to the planned bytes, order is global", async () => {
		const input: PrepInput = {
			kind: "rows", sourceFormat: "csv",
			tables: [{ name: "a", blob: new Blob([makeCsv(20)]) }, { name: "b", blob: new Blob(["x,y\n1,2\n3,4\n"]) }],
		};
		const plan = await planBundle(input);
		expect(plan.partCount).toBe(plan.tables![0].parts.length + plan.tables![1].parts.length);
		const manifest = buildManifest(plan, { jobId: "job-abc123", application: "kanon", config: { k_anonymize: { k: 2 } } });
		expect(validateManifest(manifest)).toEqual([]);
		expect((manifest.tables![0] as any).scan).toBeUndefined();
		const keys = await deriveBundleKeys(new Uint8Array(32).fill(3));
		const got: SealedObject[] = [];
		const objs = await sealBundle(input, plan, manifest, keys, async (o) => void got.push(o));
		expect(objs.length).toBe(plan.partCount + 1);
		expect(objs[objs.length - 1].name).toBe("manifest.enc");
		const p0 = await openObject(keys.input, aad.input("job-abc123", 0, plan.partCount), got[0].object);
		expect(await sha256Hex(p0)).toBe(plan.tables![0].parts[0].plaintext_sha256);
		expect(got[0].name).toBe(partName(0));
		const m = JSON.parse(new TextDecoder().decode(await openObject(keys.manifest, aad.manifest("job-abc123"), got[got.length - 1].object)));
		expect(m.job_id).toBe("job-abc123");
	});
	test("a changed input is caught between plan and seal", async () => {
		const blobs = [new Blob([makeCsv(5)])];
		const input: PrepInput = { kind: "rows", sourceFormat: "csv", tables: [{ name: "t", blob: blobs[0] }] };
		const plan = await planBundle(input);
		const manifest = buildManifest(plan, { jobId: "job-abc123", application: "kanon", config: {} });
		const keys = await deriveBundleKeys(new Uint8Array(32));
		input.tables[0].blob = new Blob([makeCsv(5).replace("line 1", "LINE 1")]);
		await expect(sealBundle(input, plan, manifest, keys, async () => {})).rejects.toThrow("changed");
	});
	test("files: one part per file, relative paths, traversal refused", async () => {
		const input: PrepInput = {
			kind: "files", sourceFormat: "dicom",
			files: [{ path: "a/1.dcm", blob: new Blob([new Uint8Array([1, 2, 3])]) }, { path: "a/b/2.dcm", blob: new Blob([new Uint8Array([4])]), mediaType: "application/dicom" }],
		};
		const plan = await planBundle(input);
		const m = buildManifest(plan, { jobId: "job-abc123", application: "skald_dicom", config: {} });
		expect(validateManifest(m)).toEqual([]);
		expect(m.files!.map((f) => f.path)).toEqual(["a/1.dcm", "a/b/2.dcm"]);
		await expect(planBundle({ kind: "files", sourceFormat: "dicom", files: [{ path: "../x", blob: new Blob([new Uint8Array([1])]) }] })).rejects.toThrow("Unsafe");
	});
	test("validateManifest rejects what the schema rejects", () => {
		expect(validateManifest({ bundle_version: 1 }).length).toBeGreaterThan(0);
		expect(validateManifest({ bundle_version: 1, job_id: "job-abc123", application: "kanon", kind: "rows", source_format: "csv", part_count: 1, config: {}, tables: [{ name: "t", header: ["a"], parts: [{ part: 0, rows: 1, plaintext_bytes: 1, plaintext_sha256: "x" }] }] })).toContain("bad row part");
	});
});

describe("excel", () => {
	test("sheets become tables and convert back", async () => {
		const wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["a", "b"], [1, "x,y"], [2, "z"]]), "People");
		XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["c"], ["q"]]), "Other");
		const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" });
		const tables = await workbookToCsvTables(new Blob([bytes]));
		expect(tables.map((t) => t.name)).toEqual(["People", "Other"]);
		const back = await csvTablesToWorkbook(tables.map((t) => ({ name: t.name, csv: t.blob })));
		const wb2 = XLSX.read(back, { type: "array" });
		expect(XLSX.utils.sheet_to_json(wb2.Sheets.People, { header: 1 })).toEqual([["a", "b"], ["1", "x,y"], ["2", "z"]]); // CSV is text; numbers come back as text on purpose (leading zeros)
	});
	test("sheet names stay valid and unique", () => {
		expect(safeSheetNames(["a/b", "A_b", "x".repeat(40)])[1]).not.toBe("a_b");
		expect(safeSheetNames(["x".repeat(40)])[0].length).toBe(31);
	});
});

describe("prepareInputs", () => {
	test("several CSVs become several tables; a folder becomes files with paths", async () => {
		const { prepareInputs } = await import("./prepareInputs");
		const a = new File(["x,y\n1,2\n"], "left.csv");
		const b = new File(["x,z\n1,3\n"], "right.csv");
		const r = await prepareInputs([a, b]);
		expect(r.kind === "rows" && r.tables.map((t) => t.name)).toEqual(["left", "right"]);
		const d = new File([new Uint8Array([1])], "IM0001");
		Object.defineProperty(d, "webkitRelativePath", { value: "scan/IM0001" });
		const f = await prepareInputs([d], { folder: true });
		expect(f.kind === "files" && f.files[0].path).toBe("scan/IM0001");
		// A folder of tables stays tables (the VM reads rows), one per file.
		const c = new File(["x,y\n1,2\n"], "a.csv");
		Object.defineProperty(c, "webkitRelativePath", { value: "dir/a.csv" });
		const t = await prepareInputs([c], { folder: true });
		expect(t.kind === "rows" && t.tables.map((x) => x.name)).toEqual(["dir_a"]);
	});
});

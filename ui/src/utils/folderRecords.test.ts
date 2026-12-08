import { describe, it, expect } from "bun:test";
import { collectFolder } from "./folderBundle";
import { summariseFolderRecords } from "./folderRecords";
import { previewJsonHead, previewCsvHead } from "./headPreview";

const pick = (relativePath: string, content: string) => ({
	relativePath,
	file: new File([content], relativePath.split("/").pop()!),
});

describe("previewJsonHead", () => {
	const patient = JSON.stringify({ name: "A", age: 40, visits: [{ date: "2025-01-01" }] });

	it("reads a patient with a nested list as one record when asked to", async () => {
		const head = await previewJsonHead(new File([patient], "p.json"), 1 << 20, 10, {
			objectIsRecord: true,
		});
		expect(head.rows).toHaveLength(1);
		expect(head.columns).toEqual(["name", "age", "visits"]);
		expect(head.estimatedRowCount).toBe(1);
	});

	it("does not mistake a nested array for the top-level record array", async () => {
		// Used to find the "[" of `visits` and preview the visits as records.
		const head = await previewJsonHead(new File([patient], "p.json"), 1 << 20, 10);
		expect(head.columns).not.toContain("name");
		expect(head.columns).toEqual(["date"]); // wrapper reading, unchanged for single files
	});

	it("reads a flat object as one record instead of failing", async () => {
		const head = await previewJsonHead(new File(['{"id":1,"city":"Pune"}'], "p.json"), 1 << 20, 10);
		expect(head.rows).toEqual([{ id: 1, city: "Pune" }]);
	});

	it("still reads a top-level array, with leading whitespace", async () => {
		const head = await previewJsonHead(new File(['\n  [{"a":1},{"a":2}]'], "p.json"), 1 << 20, 10);
		expect(head.rows).toHaveLength(2);
	});
});

describe("previewCsvHead row count", () => {
	it("does not count a trailing newline as a row", async () => {
		const head = await previewCsvHead(new File(["id,age\n1,2\n3,4\n"], "a.csv"), 1 << 20, 1);
		expect(head.estimatedRowCount).toBe(2);
	});
});

describe("summariseFolderRecords", () => {
	it("unions columns across one-patient-per-file JSON and counts one record per file", async () => {
		const sel = await collectFolder(
			[
				pick("p/a.json", '{"id":1,"age":30}'),
				pick("p/b.json", '{"id":2,"age":41,"allergy":"nuts"}'),
				pick("p/c.json", '{"id":3,"age":52,"visits":[{"d":1}]}'),
			],
			["json"]
		);
		const summary = await summariseFolderRecords(sel);
		expect(summary.columns).toEqual(["id", "age", "allergy", "visits"]);
		expect(summary.partialColumns).toEqual(["allergy", "visits"]);
		expect(summary.estimatedRows).toBe(3);
		expect(summary.exact).toBe(true);
	});

	it("sums CSV rows and unions headers", async () => {
		const sel = await collectFolder(
			[pick("m/jan.csv", "id,age\n1,2\n3,4\n"), pick("m/feb.csv", "id,age,city\n5,6,Goa\n")],
			["csv"]
		);
		const summary = await summariseFolderRecords(sel);
		expect(summary.estimatedRows).toBe(3);
		expect(summary.columns).toEqual(["id", "age", "city"]);
		expect(summary.partialColumns).toEqual(["city"]);
	});

	it("names the file that cannot be read", async () => {
		const sel = await collectFolder([pick("x/ok.json", '{"a":1}'), pick("x/bad.json", "{nope")], ["json"]);
		await expect(summariseFolderRecords(sel)).rejects.toThrow(/^bad\.json: /);
	});
});

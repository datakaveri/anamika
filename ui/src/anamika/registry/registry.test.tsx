// @ts-nocheck
import { describe, expect, test } from "bun:test";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { DEFAULT_PICK, pickerKey, toChoices, usableKeys } from "./keyChoices";
import ColumnKeyPicker from "./ColumnKeyPicker";
import { choiceId, fetchExploreGrid } from "./exploreGrid";
import { aad, deriveBundleKeys, sealObject } from "../bundle/bundleCrypto";

const keys = [
	{ key_id: "k1", name: "regno salt", kind: "hmac_salt", created_at: "" },
	{ key_id: "k2", name: "old", kind: "hmac_salt", created_at: "", revoked_at: "x" },
	{ key_id: "k3", name: "aes", kind: "aes_key", created_at: "" },
];

describe("key choices", () => {
	test("default is a per-job key for every column", () => {
		const cols = [{ column: "a", kind: "hmac_salt" }, { column: "b", kind: "hmac_salt" }];
		expect(toChoices(cols, {}).choices.map((c) => c.mode)).toEqual(["job", "job"]);
		expect(DEFAULT_PICK.mode).toBe("job");
	});
	test("only unrevoked keys of the right kind are offered", () => {
		expect(usableKeys(keys, "hmac_salt").map((k) => k.key_id)).toEqual(["k1"]);
	});
	test("incomplete saved / save-new picks are reported, not defaulted", () => {
		const c = { column: "a", kind: "hmac_salt" };
		expect(toChoices([c], { [pickerKey(c)]: { mode: "saved" } }).error).toContain("saved key");
		expect(toChoices([c], { [pickerKey(c)]: { mode: "save-new", name: "  " } }).error).toContain("Name");
		expect(toChoices([c], { [pickerKey(c)]: { mode: "save-new", name: "n" } }).choices[0]).toMatchObject({ mode: "save-new", name: "n" });
	});
});

describe("ColumnKeyPicker", () => {
	test("renders a row per column with the default selection", () => {
		const { container } = render(<ColumnKeyPicker columns={[{ column: "regno", kind: "hmac_salt" }]} savedKeys={keys} value={{}} onChange={() => {}} />);
		expect(container.textContent).toContain("regno");
		expect(container.textContent).toContain("New key (this job only)");
		cleanup();
	});
	test("save-new shows a name field", () => {
		const c = { column: "regno", kind: "hmac_salt" };
		render(<ColumnKeyPicker columns={[c]} savedKeys={keys} value={{ [pickerKey(c)]: { mode: "save-new" } }} onChange={() => {}} />);
		expect(screen.getByLabelText("Name")).toBeTruthy();
		cleanup();
	});
});

describe("explore grid", () => {
	test("decrypts measure/summary.enc and ids cells", async () => {
		const k = await deriveBundleKeys(new Uint8Array(32).fill(9));
		const grid = { pass: "pass1", k_optimal: 5, suppression_limit: 0.01, total_records: 10, parameter_grid: [{ k: 5, suppression_limit: 0.01, feasible: true, dm_star: 1, best_node: [], num_equivalence_classes: 1, suppression_count: 0 }] };
		const obj = await sealObject(k.summary, aad.measureSummary("job-abc123"), new TextEncoder().encode(JSON.stringify(grid)));
		let asked = "";
		const g = await fetchExploreGrid({
			downloadUrl: "https://a/c/staging/job-abc123/apply/?sig=1", jobId: "job-abc123", summaryKey: k.summary,
			fetchImpl: async (u) => { asked = u; return new Response(obj); },
		});
		expect(asked).toBe("https://a/c/staging/job-abc123/measure/summary.enc?sig=1");
		expect(g.k_optimal).toBe(5);
		expect(choiceId(g.parameter_grid[0])).toBe("k=5;sl=0.01");
		expect(choiceId({ ...g.parameter_grid[0], id: "row-7" })).toBe("row-7");
	});
});

// @ts-nocheck
import { describe, expect, test } from "bun:test";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { DEFAULT_PICK, pickerKey, toChoices, usableKeys } from "./keyChoices";
import ColumnKeyPicker from "./ColumnKeyPicker";
import { cellFor, fetchExploreGrid } from "./exploreGrid";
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

describe("saved vault choice", () => {
	test("toChoices attaches the saved vault key's vault_id", () => {
		const c = { column: "phone", kind: "vault_key" as const };
		const saved = [{ key_id: "k1", vault_id: "v1", name: "n", kind: "vault_key" as const, created_at: "" }];
		expect(toChoices([c], { [pickerKey(c)]: { mode: "saved", keyId: "k1" } }, saved).choices[0]).toMatchObject({ keyId: "k1", vaultId: "v1" });
	});
});

describe("ColumnKeyPicker", () => {
	test("renders a row per column with the default selection", () => {
		const { container } = render(<ColumnKeyPicker columns={[{ column: "regno", kind: "hmac_salt" }]} savedKeys={keys} value={{}} onChange={() => {}} />);
		expect(container.textContent).toContain("regno");
		expect(container.textContent).toContain("New key (this job only)");
		cleanup();
	});
	test("a tokenised column says its job-only key is not reversible; Save as… is offered as the reversible choice", () => {
		const c = { column: "phone", kind: "vault_key" as const };
		const { container } = render(<ColumnKeyPicker columns={[c]} savedKeys={keys} value={{}} onChange={() => {}} />);
		expect(container.textContent).toContain("cannot be reversed");
		cleanup();
		const h = render(<ColumnKeyPicker columns={[{ column: "regno", kind: "hmac_salt" }]} savedKeys={keys} value={{}} onChange={() => {}} />);
		expect(h.container.textContent).not.toContain("cannot be reversed");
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
	test("reads GET /grid's link, decrypts measure/summary.enc, maps cells to ParameterGrid and ids", async () => {
		const k = await deriveBundleKeys(new Uint8Array(32).fill(9));
		const cell = (kk, sl, dm, feasible = true, id) => ({ id, k: kk, suppression_limit: sl, feasible, dm_star: dm, best_node: [], num_equivalence_classes: 1, suppression_count: 0 });
		const m = { summary_version: 1, grid: [cell(5, 0.01, 9, true, "c-a"), cell(10, 0.01, 3, true, "c-b"), cell(50, 0, 1, false, "c-c")], extra: { total_records: 77 } };
		const obj = await sealObject(k.summary, aad.measureSummary("job-abc123"), new TextEncoder().encode(JSON.stringify(m)));
		let asked = "";
		const g = await fetchExploreGrid({
			gridUrl: "https://a/c/staging/job-abc123/measure?sig=1", jobId: "job-abc123", summaryKey: k.summary,
			fetchImpl: async (u) => { asked = u; return new Response(obj); },
		});
		expect(asked).toBe("https://a/c/staging/job-abc123/measure/summary.enc?sig=1");
		// recommendation = lowest dm_star among feasible cells when extra gives none
		expect(g.pass1).toMatchObject({ pass: "pass1", k_optimal: 10, suppression_limit: 0.01, total_records: 77 });
		expect(cellFor(g, 10, 0.01).id).toBe("c-b"); // /approve choice = the cell id
		expect(cellFor(g, 7, 0.01)).toBeUndefined();
	});
	test("a cell without an id is refused", async () => {
		const k = await deriveBundleKeys(new Uint8Array(32).fill(9));
		const obj = await sealObject(k.summary, aad.measureSummary("job-abc123"), new TextEncoder().encode(JSON.stringify({ summary_version: 1, grid: [{ k: 5 }] })));
		await expect(fetchExploreGrid({ gridUrl: "https://a/m?s=1", jobId: "job-abc123", summaryKey: k.summary, fetchImpl: async () => new Response(obj) })).rejects.toThrow("no id");
	});
});

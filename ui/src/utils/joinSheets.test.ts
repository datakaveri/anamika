import { describe, it, expect } from "bun:test";
import { buildSheetJoins } from "./joinSheets";

const patients = { name: "Patients", rows: [{ patient_id: "p1", Age: 40 }] };
const visits = { name: "Visits", rows: [{ patient_id: "p1", diagnosis: "J45" }] };
const labs = { name: "Labs", rows: [{ patient_id: "p1", hb: 13 }] };

describe("buildSheetJoins", () => {
	it("joins every other sheet onto the first, keeping unmatched rows", () => {
		expect(buildSheetJoins([patients, visits, labs], ["patient_id"])).toEqual({
			sheetJoins: [
				{ left: "Patients", right: "Visits", on: ["patient_id"], how: "outer" },
				{ left: "Patients", right: "Labs", on: ["patient_id"], how: "outer" },
			],
			problem: null,
		});
	});

	it("reports a key that a sheet does not have, instead of failing in the enclave", () => {
		const r = buildSheetJoins([patients, { name: "Notes", rows: [{ note: "x" }] }], ["patient_id"]);
		expect(r.sheetJoins).toEqual([]);
		expect(r.problem).toContain('"Notes" has no "patient_id"');
	});

	it("does nothing for one sheet or no key", () => {
		expect(buildSheetJoins([patients], ["patient_id"]).sheetJoins).toEqual([]);
		expect(buildSheetJoins([patients, visits], []).sheetJoins).toEqual([]);
	});
});

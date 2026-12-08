import { describe, it, expect } from "bun:test";
import { fieldKey, fromFieldKey } from "./fieldKey";

describe("fieldKey", () => {
	it("leaves ordinary column names unchanged, so existing configs keep their keys", () => {
		for (const name of ["phone", "Patient Name", "dob_year", "BloodGroup", "a-b c"]) {
			expect(fieldKey(name)).toBe(name);
		}
	});

	it("produces a key with no path separators for a nested path", () => {
		const key = fieldKey("[].citizen_documents_details[].document");
		expect(key).not.toMatch(/[.[\]]/);
	});

	it("round-trips, including a literal percent sign", () => {
		for (const name of ["[].a.b", "a.b", "x[]", "50%.share", "%2E", "plain"]) {
			expect(fromFieldKey(fieldKey(name))).toBe(name);
		}
	});
});

import { describe, it, expect } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import NestedOutputPreview from "./NestedOutputPreview";

const before = [
	{
		id: "c-1",
		citizen_details: { name: "Ravi", phone: "9812345678" },
		district_details: { name: "Hisar" },
		created: "31/12/2025, 12:40 PM",
	},
];
const section = {
	nested_json: true,
	keep: ["[].district_details.name"],
	suppress: ["[].citizen_details.name"],
	hashing_with_salt: ["[].id"],
	masking: [{ column: "[].citizen_details.phone", characters_to_mask: [3, 4, 5, 6] }],
};

const html = (afterRows: Record<string, unknown>[]) =>
	renderToStaticMarkup(<NestedOutputPreview beforeRows={before} afterRows={afterRows} section={section} />);

describe("NestedOutputPreview", () => {
	it("shows each path with its technique, before and after", () => {
		const out = html([
			{
				id: "9f2c…",
				citizen_details: { phone: "98****5678" },
				district_details: { name: "Hisar" },
				created: "12/2025",
			},
		]);
		expect(out).toContain("[].citizen_details.phone");
		expect(out).toContain("Masked");
		expect(out).toContain("98****5678");
		expect(out).toContain("Released unchanged");
		// Suppressed and gone from the output: "removed", not a blank.
		expect(out).toContain("removed");
		// Nested values are shown as values, never as "[object Object]".
		expect(out).not.toContain("[object Object]");
		expect(out).not.toContain("not suppressed");
	});

	it("flags a configured field that went missing from the output", () => {
		const out = html([{ id: "x", citizen_details: {}, created: "12/2025" }]);
		expect(out).toContain("not suppressed");
		expect(out).toContain("[].district_details.name");
	});

	it("refuses to present the hash salt as the anonymised data", () => {
		const out = html([{ hash_salt: "4f1c9a" }]);
		expect(out).toContain("key material");
		expect(out).not.toContain("Before vs After");
	});
});

import { describe, expect, it } from "bun:test";
import { diffBundles } from "./fhirDiff";

const bundle = (...resources: object[]) => ({ resourceType: "Bundle", entry: resources.map((resource) => ({ resource })) });
const leaf = (r: { leaves: { path: string; status: string }[] }, path: string) => r.leaves.find((l) => l.path === path)?.status;

describe("diffBundles", () => {
	const before = bundle(
		{
			resourceType: "Patient", id: "p1", gender: "female", birthDate: "1979-08-12", name: [{ text: "Meera" }],
			identifier: [
				{ system: "https://uidai.gov.in/aadhaar", value: "5821 4473 9016" },
				{ system: "https://naco.gov.in/art", value: "ART-1" },
				{ system: "https://eci.gov.in/epic", value: "HRV1" },
			],
		},
		{ resourceType: "Observation", id: "o1", status: "final", code: { text: "Haemoglobin" }, valueQuantity: { value: 11.4 } },
		{ resourceType: "Observation", id: "o2", status: "final", code: { text: "patient mobile" }, valueString: "98765" },
		{ resourceType: "MolecularSequence", id: "m1", type: "dna" },
	);
	const after = bundle(
		{
			resourceType: "Patient", id: "x9", gender: "female", birthDate: "1979-**-**",
			identifier: [
				{ system: "https://uidai.gov.in/aadhaar", value: "hashA" },
				{ system: "https://eci.gov.in/epic", value: "hashB" },
			],
		},
		{ resourceType: "Observation", id: "y9", status: "final", code: { text: "Haemoglobin" }, valueQuantity: { value: 11.4 } },
	);
	const d = diffBundles(before, after);

	it("marks unchanged, changed and removed fields on the original", () => {
		const p = d.before[0];
		expect(leaf(p, "gender")).toBe("same");
		expect(leaf(p, "birthDate")).toBe("changed");
		expect(leaf(p, "id")).toBe("changed");
		expect(leaf(p, "name[0].text")).toBe("removed");
		expect(leaf(p, "identifier[0].value")).toBe("changed");
		// The ART identifier was removed; the voter id after it still pairs with its own copy.
		expect(leaf(p, "identifier[1].value")).toBe("removed");
		expect(leaf(p, "identifier[2].system")).toBe("same");
		expect(leaf(p, "identifier[2].value")).toBe("changed");
	});

	it("marks only changed fields on the anonymised side", () => {
		const p = d.after[0];
		expect(leaf(p, "birthDate")).toBe("changed");
		expect(leaf(p, "identifier[1].value")).toBe("changed");
		expect(leaf(p, "gender")).toBe("same");
		expect(p.leaves.some((l) => l.status === "removed")).toBe(false);
	});

	it("pairs resources by content and reports whole drops", () => {
		expect(d.before[1].status).toBe("kept");
		expect(leaf(d.before[1], "valueQuantity.value")).toBe("same");
		expect(d.before[2].status).toBe("dropped");
		expect(d.before[3].status).toBe("dropped");
		expect(d.before[3].removed).toBe(2);
		expect(d.after[1].status).toBe("kept");
	});
});

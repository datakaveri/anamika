import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import FhirOutputPreview from "./FhirOutputPreview";

const bundle = (resources: object[]) =>
	new Blob([JSON.stringify({ resourceType: "Bundle", type: "collection", entry: resources.map((r) => ({ resource: r })) })]);

const OUTPUT = bundle([
	{ resourceType: "Patient", id: "x", gender: "female", identifier: [{ system: "https://uidai.gov.in/aadhaar", value: "1bdc61" }] },
	{ resourceType: "Observation", id: "y", code: { text: "Haemoglobin" }, valueQuantity: { value: 11.4 } },
	{ resourceType: "Claim", id: "z", total: { value: 98000 } },
]);
const INPUT = bundle([{ resourceType: "Patient", id: "p", name: [{ text: "Meera Devi Sharma" }] }]);

describe("FhirOutputPreview", () => {
	afterEach(cleanup);

	it("groups resources by sheet block, with no in/out counts", async () => {
		const { container } = render(<FhirOutputPreview output={OUTPUT} input={INPUT} />);
		await waitFor(() => expect(container.textContent).toContain("1. Patient demographics"));
		expect(container.textContent).toContain("2. Patient clinical");
		expect(container.textContent).toContain("7. Financial");
		expect(container.textContent).not.toContain("resources out");
		// Block 1 opens by default; its resource opens on click and shows its fields.
		fireEvent.click(screen.getByText("Patient"));
		expect(container.textContent).toContain("identifier[0].value");
		expect(container.textContent).toContain("1bdc61");
	});

	it("searches resources, fields and values", async () => {
		const { container } = render(<FhirOutputPreview output={OUTPUT} input={INPUT} />);
		await waitFor(() => expect(container.textContent).toContain("Patient demographics"));
		fireEvent.change(screen.getByPlaceholderText(/Search a resource/), { target: { value: "haemo" } });
		expect(container.textContent).toContain('1 resource match "haemo"');
		expect(container.textContent).toContain("valueQuantity.value");
		expect(container.textContent).not.toContain("Financial");
		fireEvent.change(screen.getByPlaceholderText(/Search a resource/), { target: { value: "aadhaar" } });
		expect(container.textContent).toContain("identifier[0].system");
		expect(container.textContent).not.toContain("gender");
	});

	it("flips to the original bundle on Before, read locally", async () => {
		const { container } = render(<FhirOutputPreview output={OUTPUT} input={INPUT} />);
		await waitFor(() => expect(container.textContent).toContain("Before vs After"));
		fireEvent.click(screen.getByText("Before"));
		fireEvent.click(screen.getByText("Patient"));
		expect(container.textContent).toContain("Meera Devi Sharma");
	});

	it("says so instead of crashing when the output is not a bundle", async () => {
		const { container } = render(<FhirOutputPreview output={new Blob(["[1,2]"])} />);
		await waitFor(() => expect(container.textContent).toContain("too large to preview"));
	});
});

import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import FhirConfigPanel from "./FhirConfigPanel";
import { DEFAULT_FHIR_SELECTION, type FhirSelection } from "@/utils/fhirConfig";

function Harness({ onSel }: { onSel?: (s: FhirSelection) => void }) {
	const [sel, setSel] = useState<FhirSelection>(DEFAULT_FHIR_SELECTION);
	return (
		<FhirConfigPanel
			selection={sel}
			onChange={(s) => {
				setSel(s);
				onSel?.(s);
			}}
			resourceCounts={{ Patient: 1, Observation: 12 }}
		/>
	);
}

describe("FhirConfigPanel", () => {
	afterEach(cleanup);

	it("renders the levels, the bundle summary and the nine blocks", () => {
		const { container } = render(<Harness />);
		expect(screen.getByText(/FHIR Bundle detected: 13 resources/)).toBeTruthy();
		expect(screen.getByText("Level 1")).toBeTruthy();
		expect(container.textContent).toContain("1. Patient demographics");
		expect(container.textContent).toContain("9. Documents");
	});

	it("search opens matching blocks and filters to matching fields", () => {
		const { container } = render(<Harness />);
		fireEvent.change(screen.getByPlaceholderText(/Search a field/), { target: { value: "telecom" } });
		expect(container.textContent).toContain("Phone, mobile, email");
		expect(container.textContent).not.toContain("Date of birth");
	});

	it("switching level updates the selection", () => {
		let last: FhirSelection | null = null;
		render(<Harness onSel={(s) => (last = s)} />);
		fireEvent.click(screen.getByText("Level 3"));
		expect(last!.level).toBe(3);
	});
});

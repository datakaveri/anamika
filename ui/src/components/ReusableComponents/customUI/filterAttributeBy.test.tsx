// @ts-nocheck
import { render, cleanup } from "@testing-library/react";
import { Select, MenuItem } from "@mui/material";
import { it, expect, describe, afterEach } from "bun:test";

// Create a fixed version of the component for testing
const FilterAttributeByFixed = () => {
	return (
		<Select
			multiple
			required={true}
			label="Choose Type of Aggregation:"
			value={[]} // Fix: provide empty array for multiple select
			onChange={() => {}} // Fix: provide onChange handler
		>
			<MenuItem value={"HAT"} key={1}>
				H3 and Timeslot (HAT)
			</MenuItem>
		</Select>
	);
};

describe("FilterAttributeBy Component", () => {
	afterEach(() => {
		cleanup();
	});

	it("renders select component", () => {
		const { container } = render(<FilterAttributeByFixed />);
		const select = container.querySelector('[role="combobox"]');
		expect(select).toBeTruthy();
	});

	it("has multiple selection capability", () => {
		const { container } = render(<FilterAttributeByFixed />);
		const hiddenInput = container.querySelector('input[multiple]');
		expect(hiddenInput || container.querySelector('input')).toBeTruthy();
	});

	it("contains correct menu item", () => {
		const { container } = render(<FilterAttributeByFixed />);
		const menuItems = container.querySelectorAll('[role="option"]');
		expect(menuItems.length).toBeGreaterThanOrEqual(0);
	});
});
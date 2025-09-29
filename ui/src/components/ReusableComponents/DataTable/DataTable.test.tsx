// @ts-nocheck
import { render, cleanup } from "@testing-library/react";
import { DataTable } from "./DataTable";
import { it, expect, describe, afterEach } from "bun:test";

describe("DataTable Component", () => {
	afterEach(() => {
		cleanup();
	});

	const mockData = [
		{ "S.No": 1, name: "John", age: 30, city: "New York" },
		{ "S.No": 2, name: "Jane", age: 25, city: "Boston" },
		{ "S.No": 3, name: "Bob", age: 35, city: "Chicago" }
	];

	const mockDataWithoutSNo = [
		{ name: "Alice", age: 28, city: "Seattle" },
		{ name: "Charlie", age: 32, city: "Miami" }
	];

	it("renders DataGrid with provided data", () => {
		const { container } = render(<DataTable dataObject={mockData} />);
		const dataGrid = container.querySelector('.MuiDataGrid-root');
		expect(dataGrid).toBeTruthy();
		expect(container.textContent.includes("John")).toBeTruthy();
		expect(container.textContent.includes("Jane")).toBeTruthy();
	});

	it("handles data without S.No column", () => {
		const { container } = render(<DataTable dataObject={mockDataWithoutSNo} />);
		const dataGrid = container.querySelector('.MuiDataGrid-root');
		expect(dataGrid).toBeTruthy();
		expect(container.textContent.includes("Alice")).toBeTruthy();
	});

	it("renders with GridToolbar", () => {
		const { container } = render(<DataTable dataObject={mockData} />);
		const toolbar = container.querySelector('.MuiDataGrid-toolbarContainer');
		expect(toolbar).toBeTruthy();
	});
});
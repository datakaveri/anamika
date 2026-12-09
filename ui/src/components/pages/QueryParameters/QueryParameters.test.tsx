// @ts-nocheck
import { render, cleanup } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { Form } from "react-final-form";
import QueryParameters from "./QueryParameters";
import rootReducer from "@/store/rootReducer";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { it, expect, describe, afterEach } from "bun:test";

describe("QueryParameters Component", () => {
	const store = configureStore({ reducer: rootReducer });

	afterEach(() => {
		cleanup();
	});

	const renderComponent = (mockValues) => render(
		<Provider store={store}>
			<Form onSubmit={() => {}} initialValues={mockValues}
				render={({ form, values }) => (
					<FormControlContext.Provider value={form}>
						<FormValuesContext.Provider value={values}>
							<QueryParameters />
						</FormValuesContext.Provider>
					</FormControlContext.Provider>
				)}
			/>
		</Provider>
	);

	it("renders query parameters with title and navigation buttons", () => {
		const { container } = renderComponent({ data_type: "medical" });
		expect(container.textContent.includes("DP Query Parameters")).toBeTruthy();
		expect(container.textContent.includes("Previous")).toBeTruthy();
		expect(container.textContent.includes("Next")).toBeTruthy();
		expect(container.textContent.includes("Reset")).toBeTruthy();
	});

	it("renders medical data type specific fields", () => {
		const { container } = renderComponent({ data_type: "medical" });
		expect(container.textContent.includes("Choose the type of aggregation")).toBeTruthy();
		expect(container.textContent.includes("Choose the Binning Strategy")).toBeTruthy();
		const selects = container.querySelectorAll('[role="combobox"]');
		expect(selects.length).toBeGreaterThan(0);
	});

	it("renders spatioTemporal data type specific fields", () => {
		const { container } = renderComponent({ data_type: "spatioTemporal" });
		expect(container.textContent.includes("Choose Spatial Resolution")).toBeTruthy();
		expect(container.textContent.includes("Choose Temporal Resolution")).toBeTruthy();
		const selects = container.querySelectorAll('[role="combobox"]');
		expect(selects.length).toBeGreaterThan(2);
	});
});
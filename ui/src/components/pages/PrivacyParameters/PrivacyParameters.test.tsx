// @ts-nocheck
import { render, cleanup } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { Form } from "react-final-form";
import PrivacyParameters from "./PrivacyParameters";
import rootReducer from "@/store/rootReducer";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { it, expect, describe, afterEach } from "bun:test";

describe("PrivacyParameters Component", () => {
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
							<PrivacyParameters />
						</FormValuesContext.Provider>
					</FormControlContext.Provider>
				)}
			/>
		</Provider>
	);

	it("renders privacy parameters with title and epsilon select", () => {
		const { container } = renderComponent({ 
			data_type: "medical", 
			operations: ["dp"] 
		});
		expect(container.textContent.includes("Select Privacy Parameters")).toBeTruthy();
		expect(container.textContent.includes("Choose Privacy Loss Budget")).toBeTruthy();
		const select = container.querySelector('[role="combobox"]');
		expect(select).toBeTruthy();
	});

	it("renders secondary parameters for spatioTemporal data type", () => {
		const { container } = renderComponent({ 
			data_type: "spatioTemporal", 
			operations: ["dp"] 
		});
		expect(container.textContent.includes("Secondary Parameters")).toBeTruthy();
		expect(container.textContent.includes("Minimum number of users per HAT")).toBeTruthy();
	});

	it("shows info icons for privacy parameters", () => {
		const { container } = renderComponent({ 
			data_type: "medical", 
			operations: ["dp"] 
		});
		const infoIcons = container.querySelectorAll('[data-testid="InfoIcon"]');
		expect(infoIcons.length).toBeGreaterThan(0);
	});
});
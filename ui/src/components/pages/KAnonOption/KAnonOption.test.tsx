// @ts-nocheck
import { render, fireEvent, cleanup } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import KAnonOption from "./KAnonOption";
import rootReducer from "@/store/rootReducer";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { FormControlContext } from "@/components/pages";
// @ts-ignore - Bun test types
import { it, expect, describe, beforeEach, mock, afterEach } from "bun:test";

describe("KAnonOption Component", () => {
	let store;
	const mockDispatch = mock(() => {});
	const mockFormChange = mock(() => {});

	const mockFormContext = {
		change: mockFormChange,
	} as any;

	beforeEach(() => {
		cleanup();
		store = configureStore({ reducer: rootReducer });
		store.dispatch = mockDispatch;
	});

	afterEach(() => {
		cleanup();
		mockDispatch.mockReset();
		mockFormChange.mockReset();
	});

	const renderComponent = () => render(
		<Provider store={store}>
			<FormControlContext.Provider value={mockFormContext}>
				<KAnonOption />
			</FormControlContext.Provider>
		</Provider>
	);

	it("should render with correct title and buttons", () => {
		const { container } = renderComponent();
		
		// Check title
		const header = container.querySelector(".MuiCardHeader-title");
		expect(header?.textContent).toBe("Choose an Option");
		
		// Check buttons
		const buttons = container.querySelectorAll(".optionButtons");
		expect(buttons.length).toBe(2);
		expect(buttons[0].textContent).toBe("K - Anonymization");
		expect(buttons[1].textContent).toBe("K-Anonymization with chunking");
	});

	it("should handle K-Anonymization button clicks correctly", () => {
		const { container } = renderComponent();
		const buttons = container.querySelectorAll(".optionButtons");

		// Test first button
		fireEvent.click(buttons[0]);
		expect(mockFormChange).toHaveBeenCalledWith("operations", ["suppress", "pseudonymize", "k_anonymize"]);
		expect(mockDispatch).toHaveBeenCalledWith(incrementByAmount(3));

		mockFormChange.mockReset();
		mockDispatch.mockReset();

		// Test second button
		fireEvent.click(buttons[1]);
		expect(mockFormChange).toHaveBeenCalledWith("operations", ["suppress", "pseudonymize", "k_anonymize", "chunking"]);
		expect(mockDispatch).toHaveBeenCalledWith(incrementByAmount(3));
	});

	it("should handle Previous button click", () => {
		const { container } = renderComponent();
		
		const previousButton = Array.from(container.querySelectorAll('button')).find(btn => 
			btn.textContent?.includes('Previous')
		);

		fireEvent.click(previousButton);
		expect(mockDispatch).toHaveBeenCalledWith(incrementByAmount(2));
	});

	it("should render pipeline image and styling correctly", () => {
		const { container } = renderComponent();

		// Check image
		const image = container.querySelector('img[alt="DP_Pipeline Flow"]');
		expect(image).toBeTruthy();

		// Check button containers
		const buttonContainers = container.querySelectorAll(".buttons");
		expect(buttonContainers.length).toBe(2);
		expect(buttonContainers[0]).toHaveStyle({ marginBottom: "90px" });

		// Check icons are present
		const optionButtons = container.querySelectorAll(".optionButtons");
		optionButtons.forEach(button => {
			expect(button.querySelector("svg")).toBeTruthy();
		});
	});
});
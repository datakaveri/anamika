// @ts-nocheck
import { render, fireEvent, cleanup } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import OptionPage from "./OptionPage";
import rootReducer from "@/store/rootReducer";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { FormControlContext } from "@/components/pages";
import { it, expect, describe, afterEach, mock } from "bun:test";

// Mock CustomButton
mock.module("@/components/ReusableComponents/CustomButton/CustomButton", () => ({
	default: ({ children, onClick, startIcon, endIcon, className }: any) => (
		<button onClick={onClick} data-testid="custom-button" className={className}>
			{startIcon}
			{children}
			{endIcon}
		</button>
	)
}));

describe("OptionPage Component", () => {
	const store = configureStore({ reducer: rootReducer });
	const mockDispatch = mock(() => {});
	const mockFormChange = mock(() => {});

	afterEach(() => {
		cleanup();
		mockDispatch.mockReset();
		mockFormChange.mockReset();
	});

	const renderComponent = () => {
		store.dispatch = mockDispatch;
		return render(
			<Provider store={store}>
				<FormControlContext.Provider value={{ change: mockFormChange }}>
					<OptionPage />
				</FormControlContext.Provider>
			</Provider>
		);
	};

	it("renders option page with title and buttons", () => {
		const { container } = renderComponent();
		expect(container.textContent.includes("Choose an Option")).toBeTruthy();
		expect(container.querySelectorAll(".optionButtons").length).toBe(2);
	});

	it("handles button clicks correctly", () => {
		const { container } = renderComponent();
		const dpButton = container.querySelector(".optionButtons");
		fireEvent.click(dpButton);
		expect(mockFormChange).toHaveBeenCalledWith("operations", ["dp"]);
		expect(mockDispatch).toHaveBeenCalledWith(incrementByAmount(3));
	});

	it("renders images and icons correctly", () => {
		const { container } = renderComponent();
		const image = container.querySelector('img[alt="DP_Pipeline Flow"]');
		const icons = container.querySelectorAll("svg");
		expect(image).toBeTruthy();
		expect(icons.length).toBeGreaterThan(0);
	});
});

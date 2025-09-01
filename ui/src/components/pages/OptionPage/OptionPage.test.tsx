import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import OptionPage from "./OptionPage";
import rootReducer from "@/store/rootReducer";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { FormControlContext } from "@/components/pages";
import { it, expect, describe, beforeEach, mock, afterEach } from "bun:test";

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
	let store;
	const mockDispatch = mock((...args) => {});
	const mockFormChange = mock((...args) => {});

	const mockFormContext = {
		change: mockFormChange,
	};

	beforeEach(() => {
		cleanup();
		store = configureStore({
			reducer: rootReducer,
		});
		store.dispatch = mockDispatch;
	});

	afterEach(() => {
		cleanup();
		mockDispatch.mockReset();
		mockFormChange.mockReset();
	});

	const renderOptionPage = () => {
		return render(
			<Provider store={store}>
				<FormControlContext.Provider value={mockFormContext}>
					<OptionPage />
				</FormControlContext.Provider>
			</Provider>,
		);
	};

	it("should render the option page with correct title", () => {
		const { container } = renderOptionPage();

		const header = container.querySelector(".MuiCardHeader-title");
		expect(header).toBeInTheDocument();
		expect(header.textContent).toBe("Choose an Option");
	});

	it("should render both option buttons", () => {
		const { container } = renderOptionPage();

		const buttons = container.querySelectorAll(".optionButtons");
		expect(buttons.length).toBe(2);
		expect(buttons[0].textContent).toBe("Differentially Private Release");
		expect(buttons[1].textContent).toBe("K-Anonymized Release");
	});

	it("should handle Differential Privacy button click correctly", () => {
		const { container } = renderOptionPage();

		const dpButton = container.querySelector(".optionButtons");
		fireEvent.click(dpButton);

		expect(mockFormChange).toHaveBeenCalledWith("operations", ["dp"]);
		expect(mockDispatch).toHaveBeenCalledWith(incrementByAmount(3));
	});

	it("should handle K-Anonymization button click correctly", () => {
		const { container } = renderOptionPage();

		const buttons = container.querySelectorAll(".optionButtons");
		const kAnonButton = buttons[1];
		fireEvent.click(kAnonButton);

		expect(mockFormChange).toHaveBeenCalledWith("operations", [
			"suppress",
			"pseudonymize",
			"k_anonymize",
		]);
		expect(mockDispatch).toHaveBeenCalledWith(incrementByAmount(8));
	});

	it("should render the pipeline image", () => {
		const { container } = renderOptionPage();

		const image = container.querySelector('img[alt="DP_Pipeline Flow"]');
		expect(image).toBeInTheDocument();
		expect(image).toHaveStyle({
			width: "100%",
			height: "auto",
			display: "block",
		});
	});

	it("should have correct button styling", () => {
		const { container } = renderOptionPage();

		const buttonsContainer = container.querySelector(".buttons");
		expect(buttonsContainer).toHaveStyle({
			marginBottom: "90px",
		});
	});

	it("should render icons in buttons", () => {
		const { container } = renderOptionPage();

		const buttons = container.querySelectorAll(".optionButtons");
		buttons.forEach((button) => {
			const icon = button.querySelector("svg");
			expect(icon).toBeInTheDocument();
		});
	});
});

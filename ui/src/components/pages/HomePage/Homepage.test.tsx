import { render, fireEvent, cleanup } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import Homepage from "./Homepage";
import rootReducer from "@/store/rootReducer";
import { incrementByAmount } from "@/store/counter/counterSlice";
// @ts-ignore - Bun test types
import { it, expect, describe, beforeEach, mock, afterEach } from "bun:test";

describe("Homepage Component", () => {
	let store;
	const mockDispatch = mock((action) => action);

	beforeEach(() => {
		cleanup(); // Clean up before each test
		store = configureStore({
			reducer: rootReducer,
		});
		store.dispatch = mockDispatch;
	});

	afterEach(() => {
		cleanup(); // Clean up after each test
		mockDispatch.mockReset();
	});

	it("should render homepage content correctly", async () => {
		cleanup(); // Ensure clean DOM
		const { container } = render(
			<Provider store={store}>
				<Homepage />
			</Provider>,
		);

		// Find elements within the specific container
		const heading = container.querySelector("h1");
		const description = container.querySelector(".MuiTypography-body1");
		const button = container.querySelector(
			'[data-testid="homepage-start-button"]',
		);
		const image = container.querySelector('img[alt="Preview"]');

		expect(heading).toBeInTheDocument();
		expect(heading.textContent).toBe(
			"Try out the Secure De-Identification Pipeline",
		);
		expect(description).toBeInTheDocument();
		expect(button).toBeInTheDocument();
		expect(image).toBeInTheDocument();
		expect(image).toHaveClass("preview-image");

		cleanup(); // Clean up after this test
	});

	it("should dispatch action on button click", async () => {
		cleanup(); // Ensure clean DOM
		const { container } = render(
			<Provider store={store}>
				<Homepage />
			</Provider>,
		);

		const startButton = container.querySelector(
			'[data-testid="homepage-start-button"]',
		);
		fireEvent.click(startButton);

		expect(mockDispatch).toHaveBeenCalled();
		// Fix: properly access the first call's first argument
		expect(mockDispatch.mock.calls[0][0]).toEqual(incrementByAmount(2));

		cleanup(); // Clean up after this test
	});

	it("should have correct grid layout and styling", async () => {
		cleanup(); // Ensure clean DOM
		const { container } = render(
			<Provider store={store}>
				<Homepage />
			</Provider>,
		);

		// Grid structure
		const gridContainer = container.querySelector(".MuiGrid-container");
		const gridItems = container.querySelectorAll(".MuiGrid-item");

		expect(gridContainer).toBeInTheDocument();
		expect(gridItems.length).toBe(2);

		// Typography and styles
		const textContent = container.querySelector(".text-content");
		expect(textContent).toBeInTheDocument();

		// Image container
		const paperElement = container.querySelector(".MuiPaper-root");
		expect(paperElement).toBeInTheDocument();
		expect(paperElement).toHaveClass("MuiPaper-elevation3");

		cleanup(); // Clean up after this test
	});

	it("should handle responsive classes correctly", async () => {
		cleanup(); // Ensure clean DOM
		const { container } = render(
			<Provider store={store}>
				<Homepage />
			</Provider>,
		);

		const gridItems = container.querySelectorAll(".MuiGrid-item");

		gridItems.forEach((item) => {
			expect(item).toHaveClass("MuiGrid-grid-xs-12");
			expect(item).toHaveClass("MuiGrid-grid-md-6");
		});

		cleanup(); // Clean up after this test
	});
});
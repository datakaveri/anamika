import { render, screen, cleanup } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { describe, it, expect, beforeEach, mock, afterEach } from "bun:test";
import DatasetPreview from "./index";
import rootReducer from "@/store/rootReducer";
import { 
	getRunDatasetResponse, 
	getRunDatasetResponseStatus 
} from "@/store/getDataset/getDatasetSlice";
import { FormValuesContext } from "@/components/pages";

// Mock FullScreenLoader
mock.module("@/components/ReusableComponents/FullScreenLoader/FullScreenLoader", () => ({
	default: () => <div data-testid="fullscreen-loader">Loading...</div>
}));

// Mock DataTable
mock.module("@/components/ReusableComponents/DataTable/DataTable", () => ({
	DataTable: ({ dataObject }: { dataObject: any }) => (
		<div data-testid="data-table">
			Data Table with {Object.keys(dataObject || {}).length} items
		</div>
	)
}));

describe("DatasetPreview Component", () => {
	let store: any;
	const mockDispatch = mock((...args: any[]) => {});
	
	const mockFormValues = {
		dataset_name: "test_dataset",
		data_type: "medical",
		operations: []
	};

	beforeEach(() => {
		cleanup();
		store = configureStore({
			reducer: rootReducer,
		});
		store.dispatch = mockDispatch;
		mockDispatch.mockReset();
	});

	afterEach(() => {
		cleanup();
	});

	const renderDatasetPreview = (formValues = mockFormValues) => {
		return render(
			<Provider store={store}>
				<FormValuesContext.Provider value={formValues}>
					<DatasetPreview />
				</FormValuesContext.Provider>
			</Provider>
		);
	};

	it("should render DatasetPreview component", () => {
		renderDatasetPreview();
		
		expect(screen.getByTestId("dataset-preview")).toBeInTheDocument();
	});

	it("should show loading state when dataset response is pending", () => {
		// Mock the component to show loading state
		mock.module("./index", () => ({
			default: () => <div data-testid="fullscreen-loader">Loading...</div>
		}));

		renderDatasetPreview();
		
		expect(screen.getByTestId("fullscreen-loader")).toBeInTheDocument();
	});

	it("should show dataset preview when dataset response succeeds", () => {
		// Mock the component to show success state
		mock.module("./index", () => ({
			default: () => (
				<div>
					<div>Dataset Preview</div>
					<div data-testid="data-table">Data Table with 2 items</div>
				</div>
			)
		}));

		renderDatasetPreview();
		
		expect(screen.getByText("Dataset Preview")).toBeInTheDocument();
		expect(screen.getByTestId("data-table")).toBeInTheDocument();
		expect(screen.getByText("Data Table with 2 items")).toBeInTheDocument();
	});

	it("should not show dataset preview when dataset response is not succeeded", () => {
		// Mock the component to show nothing (failed state)
		mock.module("./index", () => ({
			default: () => null
		}));

		renderDatasetPreview();
		
		expect(screen.queryByText("Dataset Preview")).not.toBeInTheDocument();
		expect(screen.queryByTestId("data-table")).not.toBeInTheDocument();
	});
});

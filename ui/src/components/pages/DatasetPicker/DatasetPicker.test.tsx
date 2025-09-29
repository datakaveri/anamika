import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { describe, it, expect, beforeEach, mock, afterEach } from "bun:test";
import DatasetPicker from "./DatasetPicker";
import rootReducer from "@/store/rootReducer";
import {  
} from "@/store/counter/counterSlice";
import { FormControlContext, FormValuesContext } from "@/components/pages";

// Mock the DatasetPreview component
mock.module("./DatasetPreview/index", () => ({
	default: () => <div data-testid="dataset-preview">Dataset Preview</div>
}));

// Mock FullScreenLoader
mock.module("@/components/ReusableComponents/FullScreenLoader/FullScreenLoader", () => ({
	default: () => <div data-testid="fullscreen-loader">Loading...</div>
}));

// Mock ErrorComponent
mock.module("@/components/ReusableComponents/components/ErrorComponent", () => ({
	default: ({ message }: { message: string }) => <div data-testid="error-component">Error: {message}</div>
}));

// Mock InfoIconContainer
mock.module("@/components/ReusableComponents/InfoIcon/InfoIconContainer", () => ({
	default: ({ children }: { children: React.ReactNode }) => <div data-testid="info-icon">{children}</div>
}));

// Mock CustomButton
mock.module("@/components/ReusableComponents/CustomButton/CustomButton", () => ({
	default: ({ children, onClick, startIcon, endIcon }: any) => (
		<button onClick={onClick} data-testid="custom-button">
			{startIcon}
			{children}
			{endIcon}
		</button>
	)
}));

// Mock mui-rff Select to avoid Form context issues
mock.module("mui-rff", () => ({
	Select: ({ children, onClick }: any) => (
		<div data-testid="select-component" onClick={onClick}>
			{children}
		</div>
	)
}));

describe("DatasetPicker Component", () => {
	let store: any;
	const mockDispatch = mock(() => {});
	const mockFormChange = mock(() => {});
	
	// Create a more complete mock of FormApi
	const mockFormContext: any = {
		change: mockFormChange,
		// Add other required properties with correct mock implementations
		batch: mock((fn: () => void) => fn()),
		blur: mock(() => {}),
		destroyOnUnregister: false,
		focus: mock(() => {}),
		initialize: mock(() => {}),
		mutators: {},
		getRegisteredFields: mock(() => []),
		getState: mock(() => ({
			active: undefined,
			dirty: false,
			dirtyFields: {},
			dirtyFieldsSinceLastSubmit: {},
			dirtySinceLastSubmit: false,
			error: undefined,
			errors: {},
			hasSubmitErrors: false,
			hasValidationErrors: false,
			invalid: false,
			initialValues: {},
			pristine: true,
			submitError: undefined,
			submitErrors: undefined,
			submitFailed: false,
			submitSucceeded: false,
			submitting: false,
			valid: true,
			validating: false,
			values: {}
		})),
		pauseValidation: mock(() => {}),
		registerField: mock((_name: string, _subscriber: any) => (() => {})), // Returns an unsubscribe function
		reset: mock(() => {}),
		resetFieldState: mock((_name: string) => {}),
		resumeValidation: mock(() => {}),
		setConfig: mock((_name: string, _value: any) => {}),
		submit: mock(() => Promise.resolve()),
		subscribe: mock((_subscriber: any, _options?: any) => (() => {})), // Returns an unsubscribe function
		unregisterField: mock((_name: string, _subscriber: any) => {}),
		updateValidators: mock(() => {}),
		isValidationPaused: mock(() => false),
		getFieldState: mock((_name: string) => undefined),
		restart: mock((_initialValues?: any) => {}),
		submitCount: 0,
	};
	
	const mockFormValues = {
		dataset_name: "",
		data_type: "",
		operations: []
	};

	beforeEach(() => {
		cleanup();
		store = configureStore({
			reducer: rootReducer,
		});
		store.dispatch = mockDispatch;
		mockDispatch.mockReset();
		mockFormChange.mockReset();
	});

	afterEach(() => {
		cleanup();
	});

	const renderDatasetPicker = (formValues = mockFormValues) => {
		return render(
			<Provider store={store}>
				<FormControlContext.Provider value={{ ...mockFormContext }}>
					<FormValuesContext.Provider value={formValues}>
						<DatasetPicker />
					</FormValuesContext.Provider>
				</FormControlContext.Provider>
			</Provider>
		);
	};

	it("should dispatch runGetDatasetList on mount", () => {
		renderDatasetPicker();
		expect(mockDispatch).toHaveBeenCalled();
	});

	it("should show loading state when datasets are pending", () => {
		// Mock the selector to return pending status
		mock.module("@/store/getDatasetList/getDatasetListSlice", () => ({
			getRunDatasetListStatus: () => "pending",
			getRunDatasetListError: () => null,
			getRunDatasetList: () => [],
			runGetDatasetList: () => ({ type: "getDatasetList/pending" })
		}));

		renderDatasetPicker();
		expect(screen.getByTestId("fullscreen-loader")).toBeInTheDocument();
	});

	it("should show error state when datasets fail to load", () => {
		// Mock the selector to return error status
		mock.module("@/store/getDatasetList/getDatasetListSlice", () => ({
			getRunDatasetListStatus: () => "failed",
			getRunDatasetListError: () => "failed",
			getRunDatasetList: () => [],
			runGetDatasetList: () => ({ type: "getDatasetList/pending" })
		}));

		renderDatasetPicker();
		expect(screen.getByTestId("error-component")).toBeInTheDocument();
		expect(screen.getByText("Error: failed")).toBeInTheDocument();
	});

	it("should render dataset selection form when datasets load successfully", () => {
		const mockDatasets = [
			{ real_name: "medical_dataset", nice_name: "Medical Dataset" },
			{ real_name: "itms_dataset", nice_name: "ITMS Dataset" }
		];

		// Mock the selector to return success status with datasets
		mock.module("@/store/getDatasetList/getDatasetListSlice", () => ({
			getRunDatasetListStatus: () => "succeeded",
			getRunDatasetListError: () => null,
			getRunDatasetList: () => mockDatasets,
			runGetDatasetList: () => ({ type: "getDatasetList/pending" })
		}));

		renderDatasetPicker();
		
		expect(screen.getAllByText("Select a dataset")).toHaveLength(2);
		expect(screen.getByText("Select a dataset type")).toBeInTheDocument();
		expect(screen.getByText("Medical Dataset")).toBeInTheDocument();
		expect(screen.getByText("ITMS Dataset")).toBeInTheDocument();
		expect(screen.getByText("Spatio-temporal")).toBeInTheDocument();
		expect(screen.getByText("Medical")).toBeInTheDocument();
	});

	it("should show DatasetPreview when data_type is set", () => {
		const mockDatasets = [
			{ real_name: "medical_dataset", nice_name: "Medical Dataset" }
		];

		mock.module("@/store/getDatasetList/getDatasetListSlice", () => ({
			getRunDatasetListStatus: () => "succeeded",
			getRunDatasetListError: () => null,
			getRunDatasetList: () => mockDatasets,
			runGetDatasetList: () => ({ type: "getDatasetList/pending" })
		}));

		renderDatasetPicker({ ...mockFormValues, data_type: "medical" });
		
		expect(screen.getByTestId("dataset-preview")).toBeInTheDocument();
	});

	it("should not show DatasetPreview when data_type is not set", () => {
		const mockDatasets = [
			{ real_name: "medical_dataset", nice_name: "Medical Dataset" }
		];

		mock.module("@/store/getDatasetList/getDatasetListSlice", () => ({
			getRunDatasetListStatus: () => "succeeded",
			getRunDatasetListError: () => null,
			getRunDatasetList: () => mockDatasets,
			runGetDatasetList: () => ({ type: "getDatasetList/pending" })
		}));

		renderDatasetPicker();
		
		expect(screen.queryByTestId("dataset-preview")).not.toBeInTheDocument();
	});

	it("should dispatch decrement when Previous button is clicked", () => {
		const mockDatasets = [
			{ real_name: "medical_dataset", nice_name: "Medical Dataset" }
		];

		mock.module("@/store/getDatasetList/getDatasetListSlice", () => ({
			getRunDatasetListStatus: () => "succeeded",
			getRunDatasetListError: () => null,
			getRunDatasetList: () => mockDatasets,
			runGetDatasetList: () => ({ type: "getDatasetList/pending" })
		}));

		renderDatasetPicker();
		
		const previousButton = screen.getByText("Previous");
		fireEvent.click(previousButton);
		
		expect(mockDispatch).toHaveBeenCalledWith();
	});

	it("should render info icon with tooltip for dataset type selection", () => {
		const mockDatasets = [
			{ real_name: "medical_dataset", nice_name: "Medical Dataset" }
		];

		mock.module("@/store/getDatasetList/getDatasetListSlice", () => ({
			getRunDatasetListStatus: () => "succeeded",
			getRunDatasetListError: () => null,
			getRunDatasetList: () => mockDatasets,
			runGetDatasetList: () => ({ type: "getDatasetList/pending" })
		}));

		renderDatasetPicker();
		
		expect(screen.getByTestId("info-icon")).toBeInTheDocument();
	});
});
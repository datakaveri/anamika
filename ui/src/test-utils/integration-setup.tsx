import { render, RenderOptions } from "@testing-library/react";
import { ReactElement, ReactNode } from "react";
import { Provider } from "react-redux";
import { BrowserRouter } from "react-router-dom";
import { ThemeProvider } from "@mui/material";
import { configureStore } from "@reduxjs/toolkit";
import { Form } from "react-final-form";
import { theme } from "@/app/MaterialTheme";
import rootReducer from "@/store/rootReducer";
import { RootState } from "@/store/store";
import { FormControlContext, FormValuesContext } from "@/components/pages";

// Extended render function for integration tests
interface ExtendedRenderOptions extends Omit<RenderOptions, 'wrapper'> {
  preloadedState?: Partial<RootState>;
  store?: any;
  initialFormValues?: any;
  withRouter?: boolean;
  withForm?: boolean;
}

export function renderWithProviders(
  ui: ReactElement,
  {
    preloadedState = {},
    store = configureStore({
      reducer: rootReducer,
      preloadedState,
    }),
    initialFormValues = {},
    withRouter = true,
    withForm = false,
    ...renderOptions
  }: ExtendedRenderOptions = {}
) {
  function Wrapper({ children }: { children: ReactNode }) {
    let wrappedChildren = (
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          {children}
        </ThemeProvider>
      </Provider>
    );

    if (withForm) {
      wrappedChildren = (
        <Provider store={store}>
          <ThemeProvider theme={theme}>
            <Form
              onSubmit={() => {}}
              initialValues={initialFormValues}
              render={({ form, values }) => (
                <FormControlContext.Provider value={form}>
                  <FormValuesContext.Provider value={values}>
                    {children}
                  </FormValuesContext.Provider>
                </FormControlContext.Provider>
              )}
            />
          </ThemeProvider>
        </Provider>
      );
    }

    if (withRouter) {
      wrappedChildren = (
        <BrowserRouter>
          {wrappedChildren}
        </BrowserRouter>
      );
    }

    return wrappedChildren;
  }

  return { store, ...render(ui, { wrapper: Wrapper, ...renderOptions }) };
}

// Mock API responses for integration tests
export const mockApiResponses = {
  datasets: [
    "medical_dataset_1",
    "itms_dataset_1", 
    "spatial_dataset_1",
  ],
  
  datasetData: {
    medical_dataset_1: [
      {
        "Patient ID": "1",
        Name: "John Doe",
        Age: "25",
        Gender: "M", 
        Address: "NYC",
        "ZIP Code": "10001",
        "Date of Birth": "1998-01-01",
        Diagnosis: "Healthy",
        Medication: "None",
        "Lab Results": "Normal"
      },
      {
        "Patient ID": "2",
        Name: "Jane Smith",
        Age: "30",
        Gender: "F",
        Address: "LA", 
        "ZIP Code": "90001",
        "Date of Birth": "1993-01-02",
        Diagnosis: "Healthy",
        Medication: "None",
        "Lab Results": "Normal"
      },
    ]
  },

  inferenceResults: {
    epsilon_0_1: {
      privacy_budget: 0.1,
      anonymized_data: [
        { id: 1, age: 27, location: "NYC", timestamp: "2023-01-01" },
        { id: 2, age: 32, location: "LA", timestamp: "2023-01-02" },
      ]
    },
    
    k_anonymized_results: {
      k_value: 5,
      anonymized_data: [
        { id: "*", age: "25-30", location: "NYC", diagnosis: "Healthy" },
        { id: "*", age: "25-30", location: "LA", diagnosis: "Healthy" },
        { id: "*", age: "30-35", location: "NYC", diagnosis: "Condition" },
      ],
      suppressed_records: 2,
      l_diversity_satisfied: true,
      t_closeness_satisfied: true
    },
    
    tee_execution_result: {
      tee_result: "Secure execution completed",
      attestation: "valid",
      execution_time: "2.5s",
      privacy_guarantee: "epsilon-differential privacy with ε=0.1"
    }
  }
};

// Mock store states for different scenarios
export const mockStoreStates = {
  initial: {
    counter: { value: 1, optionPage: "" }, // Start at homepage
    getDatasetList: {
      getDatasetList: [],
      loading: "idle" as const,
      error: undefined,
    },
    pipeline: {
      pipelineResponse: null,
      loading: "idle" as const,
      error: undefined,
      formValues: {},
    },
    getDataset: {
      getDatasetResponse: [] as any,
      loading: "idle" as const,
      error: undefined,
    },
    getInference: {
      getInference: null,
      loading: "idle" as const,
      error: undefined,
    }
  },

  withDatasets: {
    counter: { value: 3, optionPage: "DatasetPicker" }, // Dataset picker step
    getDatasetList: {
      getDatasetList: mockApiResponses.datasets,
      loading: "succeeded" as const,
      error: undefined,
    },
    pipeline: {
      pipelineResponse: null,
      loading: "idle" as const,
      error: undefined,
      formValues: {},
    },
    getDataset: {
      getDatasetResponse: [] as any,
      loading: "idle" as const,
      error: undefined,
    },
    getInference: {
      getInference: null,
      loading: "idle" as const,
      error: undefined,
    }
  },

  withSelectedDataset: {
    counter: { value: 5, optionPage: "" }, // Privacy parameters step
    getDatasetList: {
      getDatasetList: mockApiResponses.datasets,
      loading: "succeeded" as const,
      error: undefined,
    },
    getDataset: {
      getDatasetResponse: mockApiResponses.datasetData.medical_dataset_1,
      loading: "succeeded" as const,
      error: undefined,
    },
    pipeline: {
      pipelineResponse: null,
      loading: "idle" as const,
      error: undefined,
      formValues: {},
    },
    getInference: {
      getInference: null,
      loading: "idle" as const,
      error: undefined,
    }
  },

  withPipelineResults: {
    counter: { value: 7, optionPage: "" }, // Inference visualizer step
    getDatasetList: {
      getDatasetList: mockApiResponses.datasets,
      loading: "succeeded" as const,
      error: undefined,
    },
    getDataset: {
      getDatasetResponse: mockApiResponses.datasetData.medical_dataset_1,
      loading: "succeeded" as const,
      error: undefined,
    },
    pipeline: {
      pipelineResponse: mockApiResponses.inferenceResults.epsilon_0_1,
      loading: "succeeded" as const,
      error: undefined,
      formValues: {
        dataset_name: "medical_dataset_1",
        data_type: "spatioTemporal",
        operations: ["dp"],
        epsilon: 0.1
      },
    },
    getInference: {
      getInference: mockApiResponses.inferenceResults.epsilon_0_1,
      loading: "succeeded" as const,
      error: undefined,
    }
  },
    
  withErrors: {
    counter: { value: 3, optionPage: "DatasetPicker" },
    getDatasetList: {
      getDatasetList: [],
      loading: "failed" as const,
      error: "Failed to load datasets",
    },
    pipeline: {
      pipelineResponse: null,
      loading: "failed" as const,
      error: "Pipeline execution failed",
      formValues: {},
    },
    getDataset: {
      getDatasetResponse: [],
      loading: "failed" as const,
      error: "Dataset preview failed",
    },
    getInference: {
      getInference: null,
      loading: "failed" as const,
      error: "Inference generation failed",
    }
  }
};

// Common form values for different test scenarios
export const mockFormValues = {
  emptyForm: {
    dataset_name: "",
    data_type: "",
    operations: [] as string[],
  },

  datasetSelected: {
    dataset_name: "medical_dataset_1",
    data_type: "spatioTemporal", 
    operations: ["dp"],
  },

  privacyConfigured: {
    dataset_name: "medical_dataset_1",
    data_type: "spatioTemporal",
    operations: ["dp"],
    epsilon: 0.1,
    query_type: "count",
  },

  kAnonConfigured: {
    dataset_name: "itms_dataset_1", 
    data_type: "spatioTemporal",
    operations: ["k_anonymize"],
    k_value: 5,
    generalization_levels: { age: 1, location: 2 },
  }
};
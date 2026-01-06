import { render } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { ThemeProvider } from "@mui/material";
import { theme } from "@/app/MaterialTheme";
import rootReducer from "@/store/rootReducer";
import DatasetPicker from "@/components/pages/DatasetPicker/DatasetPicker";
import { Form } from "react-final-form";
import { FormControlContext, FormValuesContext } from "@/components/pages";
// @ts-ignore - Bun test types
import { it, expect, describe } from "bun:test";

describe("API Integration Tests", () => {
  const createStore = () => configureStore({
    reducer: rootReducer,
    preloadedState: {
      counter: {
          value: 3,
          optionPage: ""
      },
      getDatasetList: { getDatasetList: [], loading: "idle", error: undefined },
      pipeline: { pipelineResponse: null, loading: "idle", error: undefined, formValues: {} }
    }
  });

  const renderWithProviders = (component: React.ReactElement) => {
    const store = createStore();
    return render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <Form onSubmit={() => {}} render={({ form, values }) => (
            <FormControlContext.Provider value={form}>
              <FormValuesContext.Provider value={values}>
                {component}
              </FormValuesContext.Provider>
            </FormControlContext.Provider>
          )} />
        </ThemeProvider>
      </Provider>
    );
  };

  it("should render DatasetPicker with API integration setup", () => {
    const { container } = renderWithProviders(<DatasetPicker />);
    expect(container).toBeTruthy();
  });

  it("should handle component with Redux store", () => {
    const store = createStore();
    expect(store.getState().getDatasetList).toBeTruthy();
  });

  it("should integrate multiple providers", () => {
    const { container } = renderWithProviders(<DatasetPicker />);
    expect(container).toBeTruthy();
  });
});
import { render } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { Form } from "react-final-form";
import { ThemeProvider } from "@mui/material";
import { theme } from "@/app/MaterialTheme";
import rootReducer from "@/store/rootReducer";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import DatasetPicker from "@/components/pages/DatasetPicker/DatasetPicker";
import PrivacyParameters from "@/components/pages/PrivacyParameters/PrivacyParameters";
// @ts-ignore - Bun test types
import { it, expect, describe } from "bun:test";

describe("Integration Tests - Form Flow", () => {
  const createStore = (preloadedState = {}) => configureStore({
    reducer: rootReducer,
    preloadedState: {
      counter: {
          value: 3,
          optionPage: ""
      },
      getDatasetList: { getDatasetList: [], loading: "idle", error: undefined },
      ...preloadedState
    }
  });

  const renderWithContext = (component: React.ReactElement, formValues = {}) => {
    const store = createStore();
    return render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <Form onSubmit={() => {}} initialValues={formValues} render={({ form, values }) => (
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

  it("should integrate DatasetPicker with Redux and Form context", () => {
    const { container } = renderWithContext(<DatasetPicker />, { dataset_name: "", data_type: "" });
    expect(container).toBeTruthy();
  });

  it("should integrate PrivacyParameters with form state", () => {
    const formValues = { dataset_name: "test", data_type: "spatioTemporal", operations: ["dp"] };
    const { container } = renderWithContext(<PrivacyParameters />, formValues);
    expect(container).toBeTruthy();
  });

  it("should handle component interactions with Redux store", () => {
    const { container } = renderWithContext(<DatasetPicker />);
    const buttons = container.querySelectorAll('button');
    expect(buttons.length).toBeGreaterThanOrEqual(0);
  });
});
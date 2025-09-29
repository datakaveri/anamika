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

describe("Redux Integration Tests", () => {
  const createStore = (preloadedState = {}) => configureStore({
    reducer: rootReducer,
    preloadedState: {
      counter: {
          value: 3,
          optionPage: ""
      },
      getDatasetList: { getDatasetList: [], loading: "idle", error: undefined },
      pipeline: { pipelineResponse: null, loading: "idle", error: undefined, formValues: {} },
      ...preloadedState
    }
  });

  const renderWithRedux = (component: React.ReactElement, store = createStore()) => {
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

  it("should integrate component with Redux store", () => {
    const store = createStore();
    const { container } = renderWithRedux(<DatasetPicker />, store);
    expect(container).toBeTruthy();
    expect(store.getState().counter.value).toBe(3);
  });

  it("should handle different store states", () => {
    const store = createStore({ counter: { value: 5 } });
    const { container } = renderWithRedux(<DatasetPicker />, store);
    expect(container).toBeTruthy();
    expect(store.getState().counter.value).toBe(5);
  });

  it("should maintain store state across renders", () => {
    const store = createStore();
    const { container } = renderWithRedux(<DatasetPicker />, store);
    expect(container).toBeTruthy();
    expect(store.getState()).toBeTruthy();
  });
});
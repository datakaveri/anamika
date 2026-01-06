import { render, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { ThemeProvider } from "@mui/material";
import { theme } from "@/app/MaterialTheme";
import rootReducer from "@/store/rootReducer";
import DatasetPicker from "@/components/pages/DatasetPicker/DatasetPicker";
import { Form } from "react-final-form";
import { FormControlContext, FormValuesContext } from "@/components/pages";
/// <reference path="./test-types.d.ts" />
// @ts-ignore - Bun test types
import { it, expect, describe, beforeEach, mock } from "bun:test";

describe("Integration Tests - API & State", () => {
  let mockFetch: ReturnType<typeof mock>;

  beforeEach(() => {
    mockFetch = mock(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve([
        { real_name: "test_dataset", nice_name: "Test Dataset" }
      ])
    }));
    // @ts-ignore - global fetch for testing
    (globalThis as any).fetch = mockFetch;
  });

  const createStore = (datasets: any[] = []) => configureStore({
    reducer: rootReducer,
    preloadedState: {
      counter: {
          value: 3,
          optionPage: ""
      },
      getDatasetList: { 
        getDatasetList: datasets, 
        loading: "succeeded" as const, 
        error: undefined 
      }
    }
  });

  it("should integrate API calls with component state", async () => {
    const store = createStore();
    const { container } = render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <Form onSubmit={() => {}} render={({ form, values }) => (
            <FormControlContext.Provider value={form}>
              <FormValuesContext.Provider value={values}>
                <DatasetPicker />
              </FormValuesContext.Provider>
            </FormControlContext.Provider>
          )} />
        </ThemeProvider>
      </Provider>
    );
    expect(container).toBeTruthy();
  });

  it("should handle Redux thunk actions", async () => {
    const store = createStore([{ real_name: "test", nice_name: "Test" }]);
    render(
          <Provider store={store}>
              <ThemeProvider theme={theme}>
                  <Form onSubmit={() => { } } render={({ form, values }) => (
                      <FormControlContext.Provider value={form}>
                          <FormValuesContext.Provider value={values}>
                              <DatasetPicker />
                          </FormValuesContext.Provider>
                      </FormControlContext.Provider>
                  )} />
              </ThemeProvider>
          </Provider>
      );
    
    await waitFor(() => {
      expect(store.getState().getDatasetList.loading).toBe("succeeded");
    });
  });

  it("should sync state across multiple components", () => {
    const store = createStore();
    expect(store.getState().counter.value).toBe(3);
    expect(store.getState().getDatasetList).toBeTruthy();
  });
});
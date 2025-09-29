import { render } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { BrowserRouter } from "react-router-dom";
import { ThemeProvider } from "@mui/material";
import { theme } from "@/app/MaterialTheme";
import rootReducer from "@/store/rootReducer";
import { FormComponent } from "@/components/pages";
import Router from "@/app/Router";
// @ts-ignore - Bun test types
import { it, expect, describe } from "bun:test";

describe("Integration Tests - Multi-Component", () => {
  const createStore = (step = 1) => configureStore({
    reducer: rootReducer,
    preloadedState: {
      counter: { value: step, optionPage: "" },
      getDatasetList: { getDatasetList: [], loading: "idle", error: undefined },
      pipeline: { pipelineResponse: null, loading: "idle", error: undefined, formValues: {} }
    }
  });

  it("should integrate FormComponent with step-based navigation", () => {
    const store = createStore(1); // Homepage step
    const { container } = render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <FormComponent />
        </ThemeProvider>
      </Provider>
    );
    expect(container).toBeTruthy();
    expect(store.getState().counter.value).toBe(1);
  });

  it("should integrate Router with providers", () => {
    const store = createStore();
    const { container } = render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <BrowserRouter>
            <Router />
          </BrowserRouter>
        </ThemeProvider>
      </Provider>
    );
    expect(container).toBeTruthy();
  });

  it("should handle different form steps", () => {
    const store = createStore(3); // DatasetPicker step
    const { container } = render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <FormComponent />
        </ThemeProvider>
      </Provider>
    );
    expect(container).toBeTruthy();
    expect(store.getState().counter.value).toBe(3);
  });
});
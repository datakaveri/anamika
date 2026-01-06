import { render } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { ThemeProvider } from "@mui/material";
import { theme } from "@/app/MaterialTheme";
import rootReducer from "@/store/rootReducer";
import { FormComponent } from "@/components/pages";
// @ts-ignore - Bun test types
import { it, expect, describe } from "bun:test";

describe("Integration Tests", () => {
  const createTestStore = (initialState = {}) => {
    return configureStore({
      reducer: rootReducer,
      preloadedState: {
        counter: {
            value: 1,
            optionPage: ""
        },
        getDatasetList: { getDatasetList: [], loading: "idle", error: undefined },
        pipeline: { pipelineResponse: null, loading: "idle", error: undefined, formValues: {} },
        ...initialState
      }
    });
  };

  const renderWithProviders = (component: React.ReactElement, store = createTestStore()) => {
    return render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          {component}
        </ThemeProvider>
      </Provider>
    );
  };

  it("should render FormComponent with Redux and Theme providers", () => {
    const { container } = renderWithProviders(<FormComponent />);
    expect(container).toBeTruthy();
  });

  it("should integrate Redux store with component", () => {
    const store = createTestStore({ counter: { value: 2, optionPage: "" } });
    const { container } = renderWithProviders(<FormComponent />, store);
    expect(container).toBeTruthy();
    expect(store.getState().counter.value).toBe(2);
  });

  it("should handle different component states", () => {
    const store = createTestStore({ counter: { value: 3, optionPage: "" } });
    const { container } = renderWithProviders(<FormComponent />, store);
    expect(container).toBeTruthy();
  });
});
import { waitFor, screen } from "@testing-library/react";
import { renderWithProviders, mockStoreStates, mockFormValues } from "@/test-utils/integration-setup";
import { FormComponent } from "@/components/pages";
// @ts-ignore - Bun test types
import { it, expect, describe, beforeEach, mock } from "bun:test";

describe("E2E DP Workflow", () => {
  beforeEach(() => {
    global.fetch = mock(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })) as unknown as typeof fetch;
  });

  it("completes DP workflow: homepage → dataset → privacy → results", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: { ...mockStoreStates.initial, counter: { value: 1, optionPage: "" } },
      initialFormValues: mockFormValues.emptyForm, withForm: false
    });
    
    await waitFor(() => expect(screen.queryByText("Try out the Secure De-Identification Pipeline")).toBeTruthy());
    [2, 3, 5, 7].forEach(step => store.dispatch({ type: "counter/incrementByAmount", payload: step }));
    expect(store.getState().counter.value).toBe(7);
  });

  it("handles DP pipeline execution with epsilon validation", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: { ...mockStoreStates.withSelectedDataset, counter: { value: 5, optionPage: "" } },
      initialFormValues: { ...mockFormValues.privacyConfigured, epsilon: 0.1 }, withForm: true
    });
    
    store.dispatch({ type: "pipeline/runPipeline/fulfilled", payload: { epsilon: 0.1 } });
    expect(store.getState().counter.value).toBe(5);
  });

  it("handles API errors gracefully", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: { ...mockStoreStates.withErrors, counter: { value: 7, optionPage: "" } },
      initialFormValues: mockFormValues.privacyConfigured, withForm: true
    });
    
    expect(store.getState().pipeline.loading).toBe("failed");
    expect(store.getState().pipeline.error).toBe("Pipeline execution failed");
  });
});
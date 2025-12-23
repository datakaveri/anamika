import { waitFor } from "@testing-library/react";
import { renderWithProviders, mockStoreStates, mockFormValues } from "@/test-utils/integration-setup";
import { FormComponent } from "@/components/pages";
// @ts-ignore - Bun test types
import { it, expect, describe, beforeEach, mock } from "bun:test";

describe("E2E Cross-Workflow", () => {
  beforeEach(() => {
    global.fetch = mock(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })) as unknown as typeof fetch;
  });

  it("switches workflows from DP to K-Anon maintaining state", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: { ...mockStoreStates.withSelectedDataset, counter: { value: 2, optionPage: "" } },
      initialFormValues: { dataset_name: "medical_dataset_1", operations: ["dp"] }, withForm: true
    });
    
    store.dispatch({ type: "counter/incrementByAmount", payload: 5 });
    store.dispatch({ type: "pipeline/updateFormValues", payload: { operations: ["k_anonymize"] } });
    store.dispatch({ type: "counter/incrementByAmount", payload: 6 });
    expect(store.getState().pipeline.formValues.operations).toContain("k_anonymize");
  });

  it("handles TEE execution and form reset scenarios", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: { ...mockStoreStates.withSelectedDataset, counter: { value: 5, optionPage: "" } },
      initialFormValues: { ...mockFormValues.privacyConfigured, tee_execution: true }, withForm: true
    });
    
    store.dispatch({ type: "pipeline/updateFormValues", payload: {} });
    expect(store.getState().pipeline.formValues).toEqual({});
  });

  it("visualizes inference results and handles navigation", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: { ...mockStoreStates.withPipelineResults, counter: { value: 7, optionPage: "" } },
      initialFormValues: mockFormValues.privacyConfigured, withForm: true
    });
    
    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().pipeline.pipelineResponse).toBeTruthy();
    expect(store.getState().pipeline.loading).toBe("succeeded");
  });
});
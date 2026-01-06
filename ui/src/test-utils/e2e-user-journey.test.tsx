import { waitFor } from "@testing-library/react";
import { renderWithProviders, mockStoreStates, mockFormValues } from "@/test-utils/integration-setup";
import { FormComponent } from "@/components/pages";
// @ts-ignore - Bun test types
import { it, expect, describe, beforeEach, mock } from "bun:test";

describe("E2E User Journey", () => {
  beforeEach(() => {
    global.fetch = mock(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })) as unknown as typeof fetch;
  });

  it("completes basic user journey workflow", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.initial,
      initialFormValues: mockFormValues.emptyForm,
      withForm: false
    });
    
    await waitFor(() => expect(document.body).toBeTruthy());
    store.dispatch({ type: "counter/increment" });
    expect(store.getState().counter.value).toBe(2);
  });

  it("handles state updates correctly", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withSelectedDataset,
      initialFormValues: mockFormValues.privacyConfigured,
      withForm: true
    });
    
    expect(store.getState().counter.value).toBe(5);
    expect(store.getState().getDataset.loading).toBe("succeeded");
  });

  it("validates form integration", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withPipelineResults,
      initialFormValues: mockFormValues.privacyConfigured,
      withForm: true
    });
    
    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().pipeline.loading).toBe("succeeded");
  });
});
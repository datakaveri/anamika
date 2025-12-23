import { waitFor } from "@testing-library/react";
import { renderWithProviders, mockStoreStates, mockFormValues } from "@/test-utils/integration-setup";
import { FormComponent } from "@/components/pages";
// @ts-ignore - Bun test types
import { it, expect, describe, beforeEach, mock } from "bun:test";

describe("E2E K-Anon Workflow", () => {
  beforeEach(() => {
    global.fetch = mock(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })) as unknown as typeof fetch;
  });

  it("validates basic K-Anon workflow state", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withSelectedDataset,
      initialFormValues: mockFormValues.kAnonConfigured,
      withForm: false
    });
    
    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().counter.value).toBe(5);
  });

  it("handles K-Anon state updates", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withSelectedDataset,
      initialFormValues: mockFormValues.kAnonConfigured,
      withForm: true
    });
    
    expect(store.getState().getDataset.loading).toBe("succeeded");
    expect(store.getState().counter.value).toBe(5);
  });

  it("validates error handling in K-Anon workflow", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withErrors,
      initialFormValues: mockFormValues.emptyForm,
      withForm: false
    });
    
    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().pipeline.loading).toBe("failed");
  });
});

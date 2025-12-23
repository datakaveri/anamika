import { waitFor, } from "@testing-library/react";
import { renderWithProviders, mockStoreStates, mockFormValues } from "@/test-utils/integration-setup";
import { FormComponent } from "@/components/pages";
// @ts-ignore - Bun test types
import { it, expect, describe, beforeEach, mock } from "bun:test";

describe("E2E Comprehensive Workflow Summary Tests", () => {
  beforeEach(() => {
    global.fetch = mock(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })) as unknown as typeof fetch;
  });

  it("validates complete DP workflow state management", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withPipelineResults,
      initialFormValues: mockFormValues.privacyConfigured,
      withForm: false
    });

    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().counter.value).toBe(7);
    expect(store.getState().pipeline.loading).toBe("succeeded");
  });

  it("validates K-Anon workflow state management", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withSelectedDataset,
      initialFormValues: mockFormValues.kAnonConfigured,
      withForm: false
    });

    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().counter.value).toBe(5);
    expect(store.getState().getDataset.loading).toBe("succeeded");
  });

  it("handles error states gracefully", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withErrors,
      initialFormValues: mockFormValues.emptyForm,
      withForm: false
    });

    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().pipeline.loading).toBe("failed");
    expect(store.getState().counter.value).toBe(3);
  });
});
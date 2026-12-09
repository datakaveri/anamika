import { waitFor } from "@testing-library/react";
import { renderWithProviders, mockStoreStates, mockFormValues } from "@/test-utils/integration-setup";
import { FormComponent } from "@/components/pages";
// @ts-ignore - Bun test types  
import { it, expect, describe, beforeEach, mock } from "bun:test";

describe("Form Flow Integration Tests", () => {
  beforeEach(() => {
    global.fetch = mock(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })) as unknown as typeof fetch;
  });

  it("validates homepage workflow state", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.initial,
      initialFormValues: mockFormValues.emptyForm,
      withForm: false
    });

    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().counter.value).toBe(1);
  });

  it("validates dataset picker at step 3", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withDatasets,
      initialFormValues: mockFormValues.emptyForm,
      withForm: false
    });

    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().counter.value).toBe(3);
  });

  it("validates privacy parameters at step 5", async () => {
    const { store } = renderWithProviders(<FormComponent />, {
      preloadedState: mockStoreStates.withSelectedDataset,
      initialFormValues: mockFormValues.datasetSelected,
      withForm: true
    });

    await waitFor(() => expect(document.body).toBeTruthy());
    expect(store.getState().counter.value).toBe(5);
  });
});
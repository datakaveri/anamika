/* eslint-disable @typescript-eslint/no-explicit-any */
import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";

export interface PipelineResponseState {
	pipelineResponse: any;
	loading: "idle" | "pending" | "succeeded" | "failed";
	error: string | undefined;
	formValues: object;
}

const initialState: PipelineResponseState = {
	pipelineResponse: null,
	loading: "idle",
	error: undefined,
	formValues: {},
};

export const pipelineSlice = createSlice({
	name: "pipeline",
	initialState,
	reducers: {
		updateFormValues: (state, action: PayloadAction<object>) => {
			state.formValues = action.payload;
		},
	},
});

export const { updateFormValues } = pipelineSlice.actions;

export const getPipelineResponse = (state: RootState) =>
	state.pipeline.pipelineResponse;
export const getPipelineStatus = (state: RootState) => state.pipeline.loading;
export const getPipelineError = (state: RootState) => state.pipeline.error;
export const getFormValues = (state: RootState) => state.pipeline.formValues;
export default pipelineSlice.reducer;

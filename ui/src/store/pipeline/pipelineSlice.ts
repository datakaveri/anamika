/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAsyncThunk, createSlice, PayloadAction } from "@reduxjs/toolkit";
import { runPipelineApi } from "./thunks/runPipelineThunk";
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

export const runPipeline: any = createAsyncThunk(
	"runPipeline",
	async (requestBody: object) => {
		console.log("runPipeline");
		const response = await runPipelineApi(requestBody);
		return response;
	}
);

export const pipelineSlice = createSlice({
	name: "pipeline",
	initialState,
	reducers: {
		updateFormValues: (state, action: PayloadAction<object>) => {
			state.formValues = action.payload;
		},
	},
	extraReducers: (builder) => {
		builder.addCase(runPipeline.fulfilled, (state, action) => {
			state.loading = "succeeded";
			state.pipelineResponse = action.payload;
		});
		builder.addCase(runPipeline.pending, (state) => {
			state.loading = "pending";
		});
		builder.addCase(runPipeline.rejected, (state, action) => {
			state.loading = "failed";
			state.error = action.error.message;
		});
	},
});

export const { updateFormValues } = pipelineSlice.actions;

export const getPipelineResponse = (state: RootState) =>
	state.pipeline.pipelineResponse;
export const getPipelineStatus = (state: RootState) => state.pipeline.loading;
export const getPipelineError = (state: RootState) => state.pipeline.error;
export const getFormValues = (state: RootState) => state.pipeline.formValues;
export default pipelineSlice.reducer;

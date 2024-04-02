import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { PipelineResponse } from "../../types/responseData";
import { runPipelineApi } from "./thunks/runPipelineThunk";
import { RootState } from "../store";

export interface PipelineResponseState {
	pipelineResponse: PipelineResponse;
	loading: "idle" | "pending" | "succeeded" | "failed";
	error: string | undefined;
}

const initialState: PipelineResponseState = {
	pipelineResponse: {} as PipelineResponse,
	loading: "idle",
	error: undefined,
};

export const runPipeline: any = createAsyncThunk(
	"runPipeline",
	async (requestBody: object) => {
		const response = await runPipelineApi(requestBody);
		return response;
	}
);

export const pipelineSlice = createSlice({
	name: "pipeline",
	initialState,
	reducers: {},
	extraReducers: (builder) => {
		builder.addCase(runPipeline.fulfilled, (state, action) => {
			state.loading = "succeeded";
			state.pipelineResponse = action.payload;
		});
		builder.addCase(runPipeline.pending, (state, action) => {
			state.loading = "pending";
		});
		builder.addCase(runPipeline.rejected, (state, action) => {
			state.loading = "failed";
			state.error = action.error.message;
		});
	},
});

export const getPipelineResponse = (state: RootState) =>
	state.pipeline.pipelineResponse;
export const getPipelineStatus = (state: RootState) => state.pipeline.loading;
export const getPipelineError = (state: RootState) => state.pipeline.error;

export default pipelineSlice.reducer;

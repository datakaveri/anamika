import { createAsyncThunk, createSlice, PayloadAction } from "@reduxjs/toolkit";
import { runTeePipelineApi } from "./thunks/runTeePipelineThunk";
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

export const runTeePipeline: any = createAsyncThunk(
	"runTeePipeline",
	async (requestBody: object) => {
		const response = await runTeePipelineApi(requestBody);
		return response;
	}
);

export const teePipelineSlice = createSlice({
	name: "teePipeline",
	initialState,
	reducers: {
		updateFormValues: (state, action: PayloadAction<object>) => {
			state.formValues = action.payload;
		},
	},
	extraReducers: (builder) => {
		builder.addCase(runTeePipeline.fulfilled, (state, action) => {
			state.loading = "succeeded";
			state.pipelineResponse = action.payload;
		});
		builder.addCase(runTeePipeline.pending, (state, action) => {
			state.loading = "pending";
		});
		builder.addCase(runTeePipeline.rejected, (state, action) => {
			state.loading = "failed";
			state.error = action.error.message;
		});
	},
});

export const { updateFormValues } = teePipelineSlice.actions;

export const getPipelineResponse = (state: RootState) =>
	state.pipeline.pipelineResponse;
export const getPipelineStatus = (state: RootState) => state.pipeline.loading;
export const getPipelineError = (state: RootState) => state.pipeline.error;
export const getFormValues = (state: RootState) => state.pipeline.formValues;
export default teePipelineSlice.reducer;

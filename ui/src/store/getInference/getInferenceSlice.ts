import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { RootState } from "../store";
import { getInferenceApi } from "./thunks/getInferenceThunk";
import { InferenceResponse } from "@/types/inferenceResponse";

export interface GetInferenceState {
	getInference: InferenceResponse;
	loading: "idle" | "pending" | "succeeded" | "failed";
	error: string | undefined;
}

const initialState: GetInferenceState = {
	getInference: {} as InferenceResponse,
	loading: "idle",
	error: undefined,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const runGetInference: any = createAsyncThunk(
	"getInference",
	async () => {
		const response = await getInferenceApi();
		return response;
	}
);

export const getInferenceSlice = createSlice({
	name: "getInference",
	initialState,
	reducers: {},
	extraReducers: (builder) => {
		builder.addCase(runGetInference.fulfilled, (state, action) => {
			state.loading = "succeeded";
			state.getInference = action.payload;
		});
		builder.addCase(runGetInference.pending, (state) => {
			state.loading = "pending";
		});
		builder.addCase(runGetInference.rejected, (state, action) => {
			state.loading = "failed";
			state.error = action.error.message;
		});
	},
});

export const getRunInference = (state: RootState) =>
	state.getInference.getInference;
export const getRunInferenceStatus = (state: RootState) =>
	state.getInference.loading;
export const getRunInferenceError = (state: RootState) =>
	state.getInference.error;

export default getInferenceSlice.reducer;

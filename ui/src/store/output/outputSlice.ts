/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { PayloadAction } from "@reduxjs/toolkit";
import { fetchOutputApi } from "./thunks/fetchOutputThunk";
import { RootState } from "../store";

export interface OutputError {
	code: string;
	message: string;
	suggested_fix?: string;
	details?: string;
}


export interface OutputResponse {
	status: "processing" | "success" | "error";
	message?: string;
	error?: OutputError;
	[key: string]: any;
}

export interface OutputState {
	output: OutputResponse | null;
	loading: "idle" | "pending" | "succeeded" | "failed";
	error: string | undefined;
}

const initialState: OutputState = {
	output: null,
	loading: "idle",
	error: undefined,
};

export const fetchOutput = createAsyncThunk(
	"output/fetchOutput",
	async () => {
		const response = await fetchOutputApi();
		return response;
	}
);

export const outputSlice = createSlice({
	name: "output",
	initialState,
	reducers: {
		clearOutput: (state) => {
			state.output = null;
			state.loading = "idle";
			state.error = undefined;
		},
		setOutputSnapshot: (state, action: PayloadAction<OutputResponse>) => {
			state.output = action.payload;
			state.loading = "succeeded";
			state.error = undefined;
		},
	},
	extraReducers: (builder) => {
		builder.addCase(fetchOutput.pending, (state) => {
			state.loading = "pending";
			state.error = undefined;
		});
		builder.addCase(fetchOutput.fulfilled, (state, action) => {
			state.output = action.payload;
			if (action.payload.status === "success" || action.payload.status === "processing") {
				state.loading = "succeeded";
				state.error = undefined;
			} else if (action.payload.status === "error") {
				state.loading = "failed";
				state.error = action.payload.error?.message;
			}
		});
		builder.addCase(fetchOutput.rejected, (state, action) => {
			state.loading = "failed";
			state.error = action.error.message;
		});
	},
});

export const { clearOutput, setOutputSnapshot } = outputSlice.actions;

export const getOutput = (state: RootState) => state.output.output;
export const getOutputStatus = (state: RootState) => state.output.loading;
export const getOutputError = (state: RootState) => state.output.error;

export default outputSlice.reducer;

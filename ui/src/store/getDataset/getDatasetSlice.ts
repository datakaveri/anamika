/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { DatasetResponse } from "../../types/datasetResponse";
import { getDatasetApi } from "./thunks/getDatasetThunk";
import { RootState } from "@/store/store";

export interface GetDatasetResponseState {
	getDatasetResponse: DatasetResponse;
	loading: "idle" | "pending" | "succeeded" | "failed";
	error: string | undefined;
}

const initialState: GetDatasetResponseState = {
	getDatasetResponse: {} as DatasetResponse,
	loading: "idle",
	error: undefined,
};

export const runGetDataset: any = createAsyncThunk(
	"getDataset",
	async (datasetName: string) => {
		const response = await getDatasetApi(datasetName);
		return response;
	}
);

export const getDatasetSlice = createSlice({
	name: "getDataset",
	initialState,
	reducers: {},
	extraReducers: (builder) => {
		builder.addCase(runGetDataset.fulfilled, (state, action) => {
			state.loading = "succeeded";
			state.getDatasetResponse = action.payload;
		});
		builder.addCase(runGetDataset.pending, (state) => {
			state.loading = "pending";
		});
		builder.addCase(runGetDataset.rejected, (state, action) => {
			state.loading = "failed";
			state.error = action.error.message;
		});
	},
});

export const getRunDatasetResponse = (state: RootState) =>
	state.getDataset.getDatasetResponse;
export const getRunDatasetResponseStatus = (state: RootState) =>
	state.getDataset.loading;
export const getRunDatasetResponseError = (state: RootState) =>
	state.getDataset.error;

export default getDatasetSlice.reducer;

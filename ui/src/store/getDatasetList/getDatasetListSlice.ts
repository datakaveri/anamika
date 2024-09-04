/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { RootState } from "../store";
import { getDatasetListApi } from "./thunks/getDatasetListThunk";

export interface GetDatasetListState {
	getDatasetList: string[];
	loading: "idle" | "pending" | "succeeded" | "failed";
	error: string | undefined;
}

const initialState: GetDatasetListState = {
	getDatasetList: [],
	loading: "idle",
	error: undefined,
};

export const runGetDatasetList: any = createAsyncThunk(
	"getDatasetList",
	async () => {
		const response = await getDatasetListApi();
		return response;
	}
);

export const getDatasetListSlice = createSlice({
	name: "getDatasetList",
	initialState,
	reducers: {},
	extraReducers: (builder) => {
		builder.addCase(runGetDatasetList.fulfilled, (state, action) => {
			state.loading = "succeeded";
			state.getDatasetList = action.payload;
		});
		builder.addCase(runGetDatasetList.pending, (state) => {
			state.loading = "pending";
		});
		builder.addCase(runGetDatasetList.rejected, (state, action) => {
			state.loading = "failed";
			state.error = action.error.message;
		});
	},
});

export const getRunDatasetList = (state: RootState) =>
	state.getDatasetList.getDatasetList;
export const getRunDatasetListStatus = (state: RootState) =>
	state.getDatasetList.loading;
export const getRunDatasetListError = (state: RootState) =>
	state.getDatasetList.error;

export default getDatasetListSlice.reducer;

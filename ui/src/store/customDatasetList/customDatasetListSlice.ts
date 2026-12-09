/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { RootState } from "../store";
import {
	getCustomDatasetListApi,
	FetchDatasetsParams,
	DatasetFile,
} from "./thunks/customDatasetListThunk";

export interface CustomDatasetListState {
	customDatasetList: DatasetFile[];
	loading: "idle" | "pending" | "succeeded" | "failed";
	error: string | undefined;
	fetchUrl: string;
}

const initialState: CustomDatasetListState = {
	customDatasetList: [],
	loading: "idle",
	error: undefined,
	fetchUrl: "",
};

export const runGetCustomDatasetList: any = createAsyncThunk(
	"customDatasetList/fetch",
	async (params: FetchDatasetsParams) => {
		const response = await getCustomDatasetListApi(params);
		return response;
	}
);

export const customDatasetListSlice = createSlice({
	name: "customDatasetList",
	initialState,
	reducers: {
		setFetchUrl: (state, action) => {
			state.fetchUrl = action.payload;
		},
		resetCustomDatasetList: (state) => {
			state.customDatasetList = [];
			state.loading = "idle";
			state.error = undefined;
		},
	},
	extraReducers: (builder) => {
		builder.addCase(runGetCustomDatasetList.fulfilled, (state, action) => {
			state.loading = "succeeded";
			state.customDatasetList = action.payload;
		});
		builder.addCase(runGetCustomDatasetList.pending, (state) => {
			state.loading = "pending";
		});
		builder.addCase(runGetCustomDatasetList.rejected, (state, action) => {
			state.loading = "failed";
			state.error = action.error.message;
		});
	},
});

export const { setFetchUrl, resetCustomDatasetList } =
	customDatasetListSlice.actions;

export const getCustomDatasetList = (state: RootState) =>
	state.customDatasetList.customDatasetList;
export const getCustomDatasetListStatus = (state: RootState) =>
	state.customDatasetList.loading;
export const getCustomDatasetListError = (state: RootState) =>
	state.customDatasetList.error;
export const getFetchUrl = (state: RootState) =>
	state.customDatasetList.fetchUrl;

export default customDatasetListSlice.reducer;


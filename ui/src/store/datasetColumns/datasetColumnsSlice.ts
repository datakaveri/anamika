/* eslint-disable @typescript-eslint/no-explicit-any */
import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "@/store/store";

export interface DatasetColumnsState {
	columns: string[];
}

const initialState: DatasetColumnsState = {
	columns: [],
};

export const datasetColumnsSlice = createSlice({
	name: "datasetColumns",
	initialState,
	reducers: {
		setDatasetColumns: (state, action: PayloadAction<string[]>) => {
			state.columns = action.payload;
		},
		clearDatasetColumns: (state) => {
			state.columns = [];
		},
	},
});

export const { setDatasetColumns, clearDatasetColumns } =
	datasetColumnsSlice.actions;

export const getDatasetColumns = (state: RootState) =>
	state.datasetColumns.columns;

export default datasetColumnsSlice.reducer;


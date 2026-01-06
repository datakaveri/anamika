import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";

interface DatasetColumnTypesState {
	columnTypes: Record<string, "int" | "float" | "string">;
}

const initialState: DatasetColumnTypesState = {
	columnTypes: {},
};

export const datasetColumnTypesSlice = createSlice({
	name: "datasetColumnTypes",
	initialState,
	reducers: {
		setDatasetColumnTypes: (
			state,
			action: PayloadAction<Record<string, "int" | "float" | "string">>
		) => {
			state.columnTypes = action.payload;
		},
		clearDatasetColumnTypes: (state) => {
			state.columnTypes = {};
		},
	},
});

export const { setDatasetColumnTypes, clearDatasetColumnTypes } =
	datasetColumnTypesSlice.actions;

export const getDatasetColumnTypes = (state: RootState) =>
	state.datasetColumnTypes.columnTypes;

export default datasetColumnTypesSlice.reducer;


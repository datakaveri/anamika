import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";

interface LocalDatasetMetadata {
	fileName: string;
	datasetName: string; // fileName without .csv
	rowCount: number;
	columnCount: number;
	previewRows: any[]; // Only first few rows for preview
}

interface LocalDatasetState {
	metadata: LocalDatasetMetadata | null;
	isLoaded: boolean;
	error: string | null;
}

const initialState: LocalDatasetState = {
	metadata: null,
	isLoaded: false,
	error: null,
};

export const localDatasetSlice = createSlice({
	name: "localDataset",
	initialState,
	reducers: {
		setLocalDatasetMetadata: (
			state,
			action: PayloadAction<LocalDatasetMetadata>
		) => {
			state.metadata = action.payload;
			state.isLoaded = true;
			state.error = null;
		},
		setLocalDatasetError: (state, action: PayloadAction<string>) => {
			state.error = action.payload;
			state.isLoaded = false;
		},
		clearLocalDataset: (state) => {
			state.metadata = null;
			state.isLoaded = false;
			state.error = null;
		},
	},
});

export const {
	setLocalDatasetMetadata,
	setLocalDatasetError,
	clearLocalDataset,
} = localDatasetSlice.actions;

export const getLocalDatasetMetadata = (state: RootState) =>
	state.localDataset.metadata;
export const getLocalDatasetFileName = (state: RootState) =>
	state.localDataset.metadata?.fileName || "";
export const getLocalDatasetName = (state: RootState) =>
	state.localDataset.metadata?.datasetName || "";
export const getLocalDatasetRowCount = (state: RootState) =>
	state.localDataset.metadata?.rowCount || 0;
export const getLocalDatasetPreviewRows = (state: RootState) =>
	state.localDataset.metadata?.previewRows || [];
export const getLocalDatasetIsLoaded = (state: RootState) =>
	state.localDataset.isLoaded;
export const getLocalDatasetError = (state: RootState) =>
	state.localDataset.error;

export default localDatasetSlice.reducer;


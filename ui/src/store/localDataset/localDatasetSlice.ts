import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";

export type LocalDatasetFormat = "csv" | "excel" | "json" | "dicom" | "image";

interface LocalDatasetMetadata {
	fileName: string;
	datasetName: string; // fileName without .csv
	rowCount: number;
	columnCount: number;
	previewRows: any[]; // Only first few rows for preview (joined/flattened)
	format?: LocalDatasetFormat; // input file format — drives which enclave app is deployed
	// For Excel: per-sheet preview rows, so the preview can show native sheet structure.
	sheets?: { name: string; rows: any[] }[];
	// Folder upload: the dataset is every file in the folder, sent as one tar;
	// the preview rows above come from `samplePath` alone.
	folder?: LocalDatasetFolder;
}

export interface LocalDatasetFolder {
	name: string;
	fileCount: number;
	/** Sum of the member files — the tar adds a little on top. */
	totalBytes: number;
	samplePath: string;
}

interface LocalDatasetState {
	metadata: LocalDatasetMetadata | null;
	isLoaded: boolean;
	error: string | null;
}

const STORAGE_KEY = "localDatasetMetadata";

const loadPersistedMetadata = (): LocalDatasetMetadata | null => {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw);
		if (parsed && typeof parsed === "object" && Array.isArray(parsed.previewRows)) {
			return parsed as LocalDatasetMetadata;
		}
	} catch {
		// corrupted entry — ignore
	}
	return null;
};

const persistedMetadata = loadPersistedMetadata();

const initialState: LocalDatasetState = {
	metadata: persistedMetadata,
	isLoaded: persistedMetadata !== null,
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
			try {
				localStorage.setItem(STORAGE_KEY, JSON.stringify(action.payload));
			} catch {
				// storage full/unavailable — preview persistence is best-effort
			}
		},
		setLocalDatasetFolder: (state, action: PayloadAction<LocalDatasetFolder>) => {
			if (!state.metadata) return;
			state.metadata.folder = action.payload;
			try {
				localStorage.setItem(STORAGE_KEY, JSON.stringify(state.metadata));
			} catch {
				// storage full/unavailable — preview persistence is best-effort
			}
		},
		setLocalDatasetError: (state, action: PayloadAction<string>) => {
			state.error = action.payload;
			state.isLoaded = false;
		},
		clearLocalDataset: (state) => {
			state.metadata = null;
			state.isLoaded = false;
			state.error = null;
			try {
				localStorage.removeItem(STORAGE_KEY);
			} catch {
				// ignore
			}
		},
	},
});

export const {
	setLocalDatasetMetadata,
	setLocalDatasetFolder,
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
export const getLocalDatasetFormat = (state: RootState) =>
	state.localDataset.metadata?.format;
export const getLocalDatasetSheets = (state: RootState) =>
	state.localDataset.metadata?.sheets;
export const getLocalDatasetFolder = (state: RootState) =>
	state.localDataset.metadata?.folder;
export const getLocalDatasetIsLoaded = (state: RootState) =>
	state.localDataset.isLoaded;
export const getLocalDatasetError = (state: RootState) =>
	state.localDataset.error;

export default localDatasetSlice.reducer;


import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import type { RootState } from "../store";

interface FileMetadata {
	fileName: string;
	fileSize: number;
	arrayBuffer: ArrayBuffer;
}

interface LocalFileSelectorState {
	sshKey: FileMetadata | null;
	symmetricKey: FileMetadata | null;
	config: {
		metadata: FileMetadata | null;
		configData: any; // The actual config JSON object
		useGeneratedConfig: boolean; // Flag to indicate if using generated config
	};
	error: string | null;
}

const initialState: LocalFileSelectorState = {
	sshKey: null,
	symmetricKey: null,
	config: {
		metadata: null,
		configData: null,
		useGeneratedConfig: true, // Default to using generated config
	},
	error: null,
};

const localFileSelectorSlice = createSlice({
	name: "localFileSelector",
	initialState,
	reducers: {
		setSSHKey: (state, action: PayloadAction<FileMetadata>) => {
			state.sshKey = action.payload;
			state.error = null;
		},
		setSymmetricKey: (state, action: PayloadAction<FileMetadata>) => {
			state.symmetricKey = action.payload;
			state.error = null;
		},
		setConfigFile: (
			state,
			action: PayloadAction<{ metadata: FileMetadata; configData: any }>
		) => {
			state.config.metadata = action.payload.metadata;
			state.config.configData = action.payload.configData;
			state.config.useGeneratedConfig = false; // User uploaded a config
			state.error = null;
		},
		setGeneratedConfig: (state, action: PayloadAction<any>) => {
			state.config.configData = action.payload;
			state.config.useGeneratedConfig = true;
			state.config.metadata = null;
			state.error = null;
		},
		toggleConfigSource: (state, action: PayloadAction<boolean>) => {
			state.config.useGeneratedConfig = action.payload;
		},
		clearSSHKey: (state) => {
			state.sshKey = null;
		},
		clearSymmetricKey: (state) => {
			state.symmetricKey = null;
		},
		clearConfig: (state) => {
			state.config.metadata = null;
			state.config.configData = null;
			state.config.useGeneratedConfig = true;
		},
		clearAllFiles: (state) => {
			state.sshKey = null;
			state.symmetricKey = null;
			state.config.metadata = null;
			state.config.configData = null;
			state.config.useGeneratedConfig = true;
			state.error = null;
		},
		setError: (state, action: PayloadAction<string>) => {
			state.error = action.payload;
		},
	},
});

export const {
	setSSHKey,
	setSymmetricKey,
	setConfigFile,
	setGeneratedConfig,
	toggleConfigSource,
	clearSSHKey,
	clearSymmetricKey,
	clearConfig,
	clearAllFiles,
	setError,
} = localFileSelectorSlice.actions;

// Selectors
export const getSSHKey = (state: RootState) => state.localFileSelector.sshKey;
export const getSymmetricKey = (state: RootState) =>
	state.localFileSelector.symmetricKey;
export const getConfigMetadata = (state: RootState) =>
	state.localFileSelector.config.metadata;
export const getConfigData = (state: RootState) =>
	state.localFileSelector.config.configData;
export const getUseGeneratedConfig = (state: RootState) =>
	state.localFileSelector.config.useGeneratedConfig;
export const getFileSelectorError = (state: RootState) =>
	state.localFileSelector.error;
export const getAllFiles = (state: RootState) => ({
	sshKey: state.localFileSelector.sshKey,
	symmetricKey: state.localFileSelector.symmetricKey,
	config: state.localFileSelector.config,
});

export default localFileSelectorSlice.reducer;


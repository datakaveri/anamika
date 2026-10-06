import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";

interface BlobUrlsState {
	inputBlobUrl: string;
	outputContainerUrl: string;
	keyVaultUrl: string;
	/**
	 * The input URL names a folder (a blob prefix ending in "/") rather than one
	 * blob. Chosen on the Data step's cloud card, before the sample is read,
	 * because it changes how a JSON sample is parsed (one record per file).
	 */
	inputIsFolder: boolean;
}

const initialState: BlobUrlsState = {
	inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/synthetic_profiles.csv.enc",
	outputContainerUrl: "https://anondata2.blob.core.windows.net/output-data/",
	keyVaultUrl: "https://anon-kv-p3dx.vault.azure.net/secrets/dataset-encryption-key/16452680acef4400baa1363dbb6d0bb6",
	inputIsFolder: false,
};

export const blobUrlsSlice = createSlice({
	name: "blobUrls",
	initialState,
	reducers: {
		setInputBlobUrl(state, action: PayloadAction<string>) {
			state.inputBlobUrl = action.payload;
		},
		setOutputContainerUrl(state, action: PayloadAction<string>) {
			state.outputContainerUrl = action.payload;
		},
		setKeyVaultUrl(state, action: PayloadAction<string>) {
			state.keyVaultUrl = action.payload;
		},
		setInputIsFolder(state, action: PayloadAction<boolean>) {
			state.inputIsFolder = action.payload;
		},
		resetBlobUrls() {
			return initialState;
		},
	},
});

export const {
	setInputBlobUrl,
	setOutputContainerUrl,
	setKeyVaultUrl,
	setInputIsFolder,
	resetBlobUrls,
} = blobUrlsSlice.actions;

export const getInputBlobUrl = (state: RootState) => state.blobUrls.inputBlobUrl;
export const getOutputContainerUrl = (state: RootState) => state.blobUrls.outputContainerUrl;
export const getKeyVaultUrl = (state: RootState) => state.blobUrls.keyVaultUrl;
export const getInputIsFolder = (state: RootState) => state.blobUrls.inputIsFolder;

export default blobUrlsSlice.reducer;

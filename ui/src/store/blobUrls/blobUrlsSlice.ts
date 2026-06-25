import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";

interface BlobUrlsState {
	inputBlobUrl: string;
	outputContainerUrl: string;
	keyVaultUrl: string;
}

const initialState: BlobUrlsState = {
	inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/synthetic_profiles.csv.enc",
	outputContainerUrl: "https://anondata2.blob.core.windows.net/output-data/",
	keyVaultUrl: "https://anon-kv-p3dx.vault.azure.net/secrets/dataset-encryption-key/16452680acef4400baa1363dbb6d0bb6",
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
		resetBlobUrls() {
			return initialState;
		},
	},
});

export const { setInputBlobUrl, setOutputContainerUrl, setKeyVaultUrl, resetBlobUrls } =
	blobUrlsSlice.actions;

export const getInputBlobUrl = (state: RootState) => state.blobUrls.inputBlobUrl;
export const getOutputContainerUrl = (state: RootState) => state.blobUrls.outputContainerUrl;
export const getKeyVaultUrl = (state: RootState) => state.blobUrls.keyVaultUrl;

export default blobUrlsSlice.reducer;

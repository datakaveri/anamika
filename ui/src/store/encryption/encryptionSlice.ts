import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { encryptFilesThunk } from './thunks/encryptFilesThunk';

export interface EncryptionState {
	isEncrypting: boolean;
	encryptionError: string | null;
	keyExtractionError: string | null;
	teePublicKey: string;
	encryptedBundle: string | null;
	encryptedBundleObject: object | null;
	bundleSize: number | null;
}

const initialState: EncryptionState = {
	isEncrypting: false,
	encryptionError: null,
	keyExtractionError: null,
	teePublicKey: '',
	encryptedBundle: null,
	encryptedBundleObject: null,
	bundleSize: null,
};

export const encryptionSlice = createSlice({
	name: 'encryption',
	initialState,
	reducers: {
		setTeePublicKey(state, action: PayloadAction<string>) {
			state.teePublicKey = action.payload;
			state.keyExtractionError = null;
		},
		clearTeePublicKey(state) {
			state.teePublicKey = '';
			state.keyExtractionError = null;
		},
		setKeyExtractionError(state, action: PayloadAction<string>) {
			state.keyExtractionError = action.payload;
			state.teePublicKey = '';
		},
		setEncrypting(state, action: PayloadAction<boolean>) {
			state.isEncrypting = action.payload;
			if (action.payload) {
				state.encryptionError = null;
			}
		},
		setEncryptionError(state, action: PayloadAction<string>) {
			state.encryptionError = action.payload;
			state.isEncrypting = false;
		},
		setEncryptedBundle(
			state,
			action: PayloadAction<{ bundle: string; bundleObject: object; size: number }>
		) {
			state.encryptedBundle = action.payload.bundle;
			state.encryptedBundleObject = action.payload.bundleObject;
			state.bundleSize = action.payload.size;
			state.isEncrypting = false;
			state.encryptionError = null;
		},
		clearEncryptedBundle(state) {
			state.encryptedBundle = null;
			state.encryptedBundleObject = null;
			state.bundleSize = null;
		},
		resetEncryptionState() {
			return initialState;
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(encryptFilesThunk.pending, (state) => {
				state.isEncrypting = true;
				state.encryptionError = null;
			})
			.addCase(encryptFilesThunk.fulfilled, (state, action) => {
				state.isEncrypting = false;
				state.encryptedBundle = action.payload.bundle;
				state.encryptedBundleObject = action.payload.bundleObject;
				state.bundleSize = action.payload.size;
				state.encryptionError = null;
			})
			.addCase(encryptFilesThunk.rejected, (state, action) => {
				state.isEncrypting = false;
				state.encryptionError = action.error.message || 'Encryption failed';
			});
	},
});

export const {
	setTeePublicKey,
	clearTeePublicKey,
	setKeyExtractionError,
	setEncrypting,
	setEncryptionError,
	setEncryptedBundle,
	clearEncryptedBundle,
	resetEncryptionState,
} = encryptionSlice.actions;

export default encryptionSlice.reducer;


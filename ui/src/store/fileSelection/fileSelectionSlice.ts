import { createSlice, PayloadAction } from '@reduxjs/toolkit';

export interface FileSelectionState {
	useGeneratedConfig: boolean;
	validationError: string | null;
}

const initialState: FileSelectionState = {
	useGeneratedConfig: true,
	validationError: null,
};

export const fileSelectionSlice = createSlice({
	name: 'fileSelection',
	initialState,
	reducers: {
		setUseGeneratedConfig(state, action: PayloadAction<boolean>) {
			state.useGeneratedConfig = action.payload;
			state.validationError = null;
		},
		setValidationError(state, action: PayloadAction<string | null>) {
			state.validationError = action.payload;
		},
		clearValidationError(state) {
			state.validationError = null;
		},
		resetFileSelectionState(_state) {
			return initialState;
		},
	},
});

export const {
	setUseGeneratedConfig,
	setValidationError,
	clearValidationError,
	resetFileSelectionState,
} = fileSelectionSlice.actions;

export default fileSelectionSlice.reducer;


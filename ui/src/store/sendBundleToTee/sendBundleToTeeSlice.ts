import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { sendBundleToTeeApi } from './thunks/sendBundleToTeeThunk';

export interface SendBundleState {
	status: 'idle' | 'loading' | 'succeeded' | 'failed';
	error: string | null;
}

const initialState: SendBundleState = {
	status: 'idle',
	error: null,
};

export const sendBundleToTee = createAsyncThunk(
	'sendBundleToTee',
	async ({ bundle, accessToken }: { bundle: string | object; accessToken: string | null }) => {
		await sendBundleToTeeApi(bundle, accessToken);
		return bundle;
	}
);

export const sendBundleToTeeSlice = createSlice({
	name: 'sendBundleToTee',
	initialState,
	reducers: {
		resetBundleStatus(state) {
			state.status = 'idle';
			state.error = null;
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(sendBundleToTee.pending, (state) => {
				state.status = 'loading';
				state.error = null;
			})
			.addCase(sendBundleToTee.fulfilled, (state) => {
				state.status = 'succeeded';
				state.error = null;
			})
			.addCase(sendBundleToTee.rejected, (state, action) => {
				state.status = 'failed';
				state.error = action.error.message || 'Failed to send bundle to TEE';
			});
	},
});

export const { resetBundleStatus } = sendBundleToTeeSlice.actions;
export default sendBundleToTeeSlice.reducer;


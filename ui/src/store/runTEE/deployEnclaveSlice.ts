import { createSlice, PayloadAction, createAsyncThunk } from '@reduxjs/toolkit';
import { deployEnclaveApi, DeployEnclaveResponse, EnclaveApplication } from './thunks/deployEnclaveThunk';

export interface DeployEnclaveState {
	status: 'idle' | 'loading' | 'succeeded' | 'failed';
	error: string | null;
	message: string | null;
}

const initialState: DeployEnclaveState = {
	status: 'idle',
	error: null,
	message: null,
};

export const deployEnclave: any = createAsyncThunk(
	'deployEnclave/deploy',
	async (application: EnclaveApplication): Promise<DeployEnclaveResponse> => {
		const response = await deployEnclaveApi(application);
		return response;
	}
);

export const deployEnclaveSlice = createSlice({
	name: 'deployEnclave',
	initialState,
	reducers: {
		resetDeployState(state) {
			state.status = 'idle';
			state.error = null;
			state.message = null;
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(deployEnclave.pending, (state) => {
				state.status = 'loading';
				state.error = null;
				state.message = null;
			})
			.addCase(deployEnclave.fulfilled, (state, action: PayloadAction<DeployEnclaveResponse>) => {
				state.status = 'succeeded';
				state.message = action.payload.description || 'Enclave deployment started successfully';
				state.error = null;
			})
			.addCase(deployEnclave.rejected, (state, action) => {
				state.status = 'failed';
				state.error = action.error.message || 'Failed to deploy enclave';
				state.message = null;
			});
	},
});

export const { resetDeployState } = deployEnclaveSlice.actions;
export default deployEnclaveSlice.reducer;


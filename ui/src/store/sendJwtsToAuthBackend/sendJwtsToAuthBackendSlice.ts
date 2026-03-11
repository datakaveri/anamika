import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import {
	sendJwtsToAuthBackendApi,
	SendJwtsToAuthBackendPayload,
} from "./thunks/sendJwtsToAuthBackendThunk";

export interface SendJwtsToAuthBackendState {
	status: "idle" | "loading" | "succeeded" | "failed";
	error: string | null;
}

const initialState: SendJwtsToAuthBackendState = {
	status: "idle",
	error: null,
};

export const sendJwtsToAuthBackend = createAsyncThunk(
	"sendJwtsToAuthBackend/send",
	async (
		{ accessToken, jwts }: SendJwtsToAuthBackendPayload,
		{ rejectWithValue }
	) => {
		if (!accessToken) {
			return rejectWithValue("Access token is required");
		}
		await sendJwtsToAuthBackendApi(accessToken, jwts);
	}
);

export const sendJwtsToAuthBackendSlice = createSlice({
	name: "sendJwtsToAuthBackend",
	initialState,
	reducers: {
		resetJwtsToAuthBackendStatus(state) {
			state.status = "idle";
			state.error = null;
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(sendJwtsToAuthBackend.pending, (state) => {
				state.status = "loading";
				state.error = null;
			})
			.addCase(sendJwtsToAuthBackend.fulfilled, (state) => {
				state.status = "succeeded";
				state.error = null;
			})
			.addCase(sendJwtsToAuthBackend.rejected, (state, action) => {
				state.status = "failed";
				state.error =
					(action.payload as string) ||
					action.error.message ||
					"Failed to send JWTs to auth backend";
			});
	},
});

export const { resetJwtsToAuthBackendStatus } = sendJwtsToAuthBackendSlice.actions;
export default sendJwtsToAuthBackendSlice.reducer;

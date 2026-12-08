import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";

export interface AuthState {
	accessToken: string | null;
	status: "idle" | "authenticated" | "unauthenticated";
	/** Local-dev stand-in for a session; never set outside localhost. */
	devMock: boolean;
}

const initialState: AuthState = {
	accessToken: null,
	status: "idle",
	devMock: false,
};

export const authSlice = createSlice({
	name: "auth",
	initialState,
	reducers: {
		setToken: (state, action: PayloadAction<string>) => {
			if (!action.payload) return;
			state.accessToken = action.payload;
			state.status = "authenticated";
			state.devMock = false;
		},
		clearToken: (state) => {
			state.accessToken = null;
			state.status = "unauthenticated";
			state.devMock = false;
		},
		setUnauthenticated: (state) => {
			state.accessToken = null;
			state.status = "unauthenticated";
			state.devMock = false;
		},
		/**
		 * Unblock the local UI without inventing a token. accessToken stays null
		 * on purpose: every caller already guards on it (sendBundleToTee omits the
		 * header, useDecryptedOutput bails), so a real request fails honestly with
		 * "no token" instead of sending a forged Bearer the middleware would
		 * reject anyway. Only the UI gates flip.
		 */
		setDevMockAuth: (state) => {
			state.accessToken = null;
			state.status = "unauthenticated";
			state.devMock = true;
		},
	},
});

export const { setToken, clearToken, setUnauthenticated, setDevMockAuth } =
	authSlice.actions;

export const selectAccessToken = (state: RootState) => state.auth.accessToken;
export const selectAuthStatus = (state: RootState) => state.auth.status;

/** True while the localhost dev bypass is standing in for a real session. */
export const selectIsDevMock = (state: RootState): boolean => state.auth.devMock;

export const selectIsAuthenticated = (state: RootState): boolean => {
	const { accessToken, status, devMock } = state.auth;
	// devMock only gates UI affordances (the home page entry buttons). It never
	// produces a token, so it cannot make an authenticated request succeed.
	return devMock || (status === "authenticated" && !!accessToken);
};

export default authSlice.reducer;

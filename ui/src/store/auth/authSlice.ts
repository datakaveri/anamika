import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";

export interface AuthState {
	accessToken: string | null;
	status: "idle" | "authenticated" | "unauthenticated";
}

const initialState: AuthState = {
	accessToken: null,
	status: "idle",
};

export const authSlice = createSlice({
	name: "auth",
	initialState,
	reducers: {
		setToken: (state, action: PayloadAction<string>) => {
			if (!action.payload) return;
			state.accessToken = action.payload;
			state.status = "authenticated";
		},
		clearToken: (state) => {
			state.accessToken = null;
			state.status = "unauthenticated";
		},
		setUnauthenticated: (state) => {
			state.accessToken = null;
			state.status = "unauthenticated";
		},
	},
});

export const { setToken, clearToken, setUnauthenticated } = authSlice.actions;

export const selectAccessToken = (state: RootState) => state.auth.accessToken;
export const selectAuthStatus = (state: RootState) => state.auth.status;

export const selectIsAuthenticated = (state: RootState): boolean => {
	const { accessToken, status } = state.auth;
	return status === "authenticated" && !!accessToken;
};

export default authSlice.reducer;

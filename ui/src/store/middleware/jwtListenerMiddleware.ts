import { createListenerMiddleware, TypedStartListening } from "@reduxjs/toolkit";
import { fetchJwtFromTee } from "../fetchJWT/fetchJWTSlice";
import { addJwt } from "../jwtManagement/jwtManagementSlice";
import type { RootState, AppDispatch } from "../store";

export const jwtListenerMiddleware = createListenerMiddleware();

export type AppStartListening = TypedStartListening<RootState, AppDispatch>;
export const startAppListening = jwtListenerMiddleware.startListening as AppStartListening;

startAppListening({
	actionCreator: fetchJwtFromTee.fulfilled,
	effect: async (action, listenerApi) => {
		if (action.payload.isReady && action.payload.jwt) {
			listenerApi.dispatch(
				addJwt({
					token: action.payload.jwt,
					source: 'attestation',
					title: action.payload.message || 'Attestation JWT',
				})
			);
		}
	},
});

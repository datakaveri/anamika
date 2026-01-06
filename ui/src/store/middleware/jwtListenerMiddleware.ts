import { createListenerMiddleware } from "@reduxjs/toolkit";
import { fetchJwtFromTee } from "../fetchJWT/fetchJWTSlice";
import { addJwt } from "../jwtManagement/jwtManagementSlice";

export const jwtListenerMiddleware = createListenerMiddleware();

jwtListenerMiddleware.startListening({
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

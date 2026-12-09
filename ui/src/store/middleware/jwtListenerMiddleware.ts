import { createListenerMiddleware, TypedStartListening } from "@reduxjs/toolkit";
import { fetchAttestation } from "../fleet/fleetSlice";
import { addJwt } from "../jwtManagement/jwtManagementSlice";
import type { RootState, AppDispatch } from "../store";

export const jwtListenerMiddleware = createListenerMiddleware();

export type AppStartListening = TypedStartListening<RootState, AppDispatch>;
export const startAppListening = jwtListenerMiddleware.startListening as AppStartListening;

/**
 * Record the middleware's attestation token for the auth backend's MAA audit.
 *
 * One token now, not one per enclave: the browser verifies the middleware and
 * nothing else, and the middleware attests the processing enclave itself at
 * dispatch. The enclave-side attestation is audited on that side, not here.
 */
startAppListening({
	actionCreator: fetchAttestation.fulfilled,
	effect: async (action, listenerApi) => {
		listenerApi.dispatch(
			addJwt({
				token: action.payload.maaJwt,
				source: "attestation",
				title: "Middleware attestation JWT",
			})
		);
	},
});

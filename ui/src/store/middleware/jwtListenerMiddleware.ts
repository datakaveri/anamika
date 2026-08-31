import { createListenerMiddleware, TypedStartListening } from "@reduxjs/toolkit";
import { fetchFleetKeys } from "../fleet/fleetSlice";
import { addJwt } from "../jwtManagement/jwtManagementSlice";
import type { RootState, AppDispatch } from "../store";

export const jwtListenerMiddleware = createListenerMiddleware();

export type AppStartListening = TypedStartListening<RootState, AppDispatch>;
export const startAppListening = jwtListenerMiddleware.startListening as AppStartListening;

/**
 * Collect every attested enclave's token for the auth backend's MAA audit.
 *
 * Previously this listened for the single /enclave/jwt fetch. The fleet has one
 * token per enclave and a job may run on any of them, so auditing only one would
 * leave no record of the enclaves that were equally eligible to receive the data.
 */
startAppListening({
	actionCreator: fetchFleetKeys.fulfilled,
	effect: async (action, listenerApi) => {
		for (const tee of action.payload.verified) {
			listenerApi.dispatch(
				addJwt({
					token: tee.maaJwt,
					source: "attestation",
					title: `Attestation JWT — ${tee.teeId}`,
				})
			);
		}
	},
});

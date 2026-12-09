import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { fetchAttestationApi } from "./thunks/fetchFleetKeysThunk";
import type { VerifiedMiddleware } from "@/types/fleetTypes";

/**
 * There is exactly one party to attest now, so there is no "some verified, some
 * rejected" state and no empty-fleet special case: either the middleware proves
 * what it is, or the service is unusable and uploading must not proceed.
 */
export type AttestationFetchStatus = "idle" | "loading" | "verified" | "failed";

export interface FleetState {
	status: AttestationFetchStatus;
	middleware: VerifiedMiddleware | null;
	error: string | null;
	fetchedAt: number | null;
}

const initialState: FleetState = {
	status: "idle",
	middleware: null,
	error: null,
	fetchedAt: null,
};

export const fetchAttestation = createAsyncThunk<VerifiedMiddleware>(
	"attestation/fetch",
	async (_, { rejectWithValue }) => {
		try {
			return await fetchAttestationApi();
		} catch (e) {
			return rejectWithValue(e instanceof Error ? e.message : "Attestation failed");
		}
	}
);

export const fleetSlice = createSlice({
	name: "attestation",
	initialState,
	reducers: {
		resetAttestationIdentity() {
			return initialState;
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchAttestation.pending, (state) => {
				state.status = "loading";
				state.error = null;
			})
			.addCase(fetchAttestation.fulfilled, (state, action: PayloadAction<VerifiedMiddleware>) => {
				state.status = "verified";
				state.middleware = action.payload;
				state.error = null;
				state.fetchedAt = Date.now();
			})
			.addCase(fetchAttestation.rejected, (state, action) => {
				state.status = "failed";
				// Clear it: a stale identity from an earlier fetch must never be
				// picked up by the job builder after a failed re-verification.
				state.middleware = null;
				state.error =
					(action.payload as string) || action.error.message || "Attestation failed";
			});
	},
});

export const { resetAttestationIdentity } = fleetSlice.actions;
export default fleetSlice.reducer;

import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { fetchFleetKeysApi, FleetVerificationResult } from "./thunks/fetchFleetKeysThunk";
import type { VerifiedTee, RejectedTee } from "@/types/fleetTypes";

/**
 * `cold` means the fleet answered with no enclaves at all — everything is
 * deallocated. It is a normal, recoverable state, not a failure: submitting a
 * job queues it, which is what powers an enclave on.
 */
export type FleetStatus = "idle" | "loading" | "verified" | "cold" | "failed";

/**
 * Whether a warm-up has been asked for, so the UI can tell "nothing is running
 * and nothing is coming" apart from "an enclave is booting, wait for it".
 * `unsupported` means the middleware has no /fleet/warm endpoint.
 */
export type WarmState = "idle" | "requested" | "unsupported";

export interface FleetState {
	status: FleetStatus;
	/** Enclaves whose attestation verified. Only these are ever encrypted to. */
	verified: VerifiedTee[];
	rejected: RejectedTee[];
	/** Enclaves the fleet reported, before verification — the "of M" in "N of M". */
	total: number;
	error: string | null;
	fetchedAt: number | null;
	warmState: WarmState;
}

const initialState: FleetState = {
	status: "idle",
	verified: [],
	rejected: [],
	total: 0,
	error: null,
	fetchedAt: null,
	warmState: "idle",
};

export const fetchFleetKeys = createAsyncThunk<FleetVerificationResult>(
	"fleet/fetchKeys",
	async (_, { rejectWithValue }) => {
		try {
			return await fetchFleetKeysApi();
		} catch (e) {
			return rejectWithValue(e instanceof Error ? e.message : "Failed to fetch fleet keys");
		}
	}
);

export const fleetSlice = createSlice({
	name: "fleet",
	initialState,
	reducers: {
		resetFleet() {
			return initialState;
		},
		setWarmState(state, action: PayloadAction<WarmState>) {
			state.warmState = action.payload;
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchFleetKeys.pending, (state) => {
				state.status = "loading";
				state.error = null;
			})
			.addCase(
				fetchFleetKeys.fulfilled,
				(state, action: PayloadAction<FleetVerificationResult>) => {
					state.status = action.payload.total === 0 ? "cold" : "verified";
					state.verified = action.payload.verified;
					state.rejected = action.payload.rejected;
					state.total = action.payload.total;
					state.error = null;
					state.fetchedAt = Date.now();
				}
			)
			.addCase(fetchFleetKeys.rejected, (state, action) => {
				state.status = "failed";
				// Nothing verified means nothing is encryptable — clear the list so no
				// stale key from an earlier fetch can be picked up by the job builder.
				state.verified = [];
				state.error =
					(action.payload as string) || action.error.message || "Failed to fetch fleet keys";
			});
	},
});

export const { resetFleet, setWarmState } = fleetSlice.actions;
export default fleetSlice.reducer;

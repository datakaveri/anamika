import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";
import { Pass1Response, PassMode } from "@/types/skaldPassTypes";

interface SelectedCell {
	k: number;
	suppression_limit: number;
}

interface SkaldPassState {
	passMode: PassMode;
	pass1Result: Pass1Response | null;
	selectedCell: SelectedCell | null;
	loading: "idle" | "pending" | "succeeded" | "failed";
	error: string | undefined;
}

const initialState: SkaldPassState = {
	// Setting the parameters by hand is the default for now: the grid search
	// costs a whole extra enclave pass before anything is generalised, so the
	// mode that runs once and does what it was asked is the safer landing
	// place. "Suggest parameters for me" stays one click away.
	passMode: "no_bounds",
	pass1Result: null,
	selectedCell: null,
	loading: "idle",
	error: undefined,
};

export const skaldPassSlice = createSlice({
	name: "skaldPass",
	initialState,
	reducers: {
		setPassMode(state, action: PayloadAction<PassMode>) {
			state.passMode = action.payload;
			if (action.payload === "no_bounds") {
				state.pass1Result = null;
				state.selectedCell = null;
			}
		},
		setSelectedCell(state, action: PayloadAction<SelectedCell | null>) {
			state.selectedCell = action.payload;
		},
		// Called when pass 1 result arrives via TEE (not via direct API call)
		setPass1Result(state, action: PayloadAction<Pass1Response>) {
			state.pass1Result = action.payload;
			state.passMode = "two_pass";
			state.selectedCell = {
				k: action.payload.k_optimal,
				suppression_limit: action.payload.suppression_limit,
			};
			state.loading = "succeeded";
		},
		resetSkaldPass() {
			return initialState;
		},
	},
});

export const { setPassMode, setSelectedCell, setPass1Result, resetSkaldPass } =
	skaldPassSlice.actions;

export const getSkaldPassMode = (state: RootState) => state.skaldPass.passMode;
export const getSkaldPass1Result = (state: RootState) =>
	state.skaldPass.pass1Result;
export const getSkaldSelectedCell = (state: RootState) =>
	state.skaldPass.selectedCell;
export const getSkaldPassLoading = (state: RootState) =>
	state.skaldPass.loading;
export const getSkaldPassError = (state: RootState) => state.skaldPass.error;

export default skaldPassSlice.reducer;

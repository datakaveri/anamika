import { createAsyncThunk, createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";
import { runSkaldPassApi } from "./thunks/runSkaldPassThunk";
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
	passMode: "no_bounds",
	pass1Result: null,
	selectedCell: null,
	loading: "idle",
	error: undefined,
};

export const runSkaldPass1 = createAsyncThunk(
	"skaldPass/runPass1",
	async (requestBody: object) => {
		const response = await runSkaldPassApi(requestBody);
		return response as Pass1Response;
	},
);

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
	extraReducers: (builder) => {
		builder
			.addCase(runSkaldPass1.pending, (state) => {
				state.loading = "pending";
				state.error = undefined;
			})
			.addCase(runSkaldPass1.fulfilled, (state, action) => {
				state.loading = "succeeded";
				state.pass1Result = action.payload;
				state.selectedCell = {
					k: action.payload.k_optimal,
					suppression_limit: action.payload.suppression_limit,
				};
			})
			.addCase(runSkaldPass1.rejected, (state, action) => {
				state.loading = "failed";
				state.error = action.error.message;
			});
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

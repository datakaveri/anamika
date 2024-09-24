import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "@/store/store";

interface EpsilonSliderState {
	value: number;
}

const initialState: EpsilonSliderState = {
	value: 0.01,
};

export const epsilonSliderSlice = createSlice({
	name: "epsilonSlider",
	initialState,
	reducers: {
		setEpsilonValue: (state, action: PayloadAction<number>) => {
			state.value = action.payload;
		},
	},
});

export const { setEpsilonValue } = epsilonSliderSlice.actions;

export const selectValue = (state: RootState) => state.epsilonSlider.value;

export default epsilonSliderSlice.reducer;
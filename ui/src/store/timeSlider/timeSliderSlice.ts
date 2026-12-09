import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "@/store/store";

interface TimeSliderState {
	value: number;
}

const initialState: TimeSliderState = {
	value: 0,
};

export const timeSliderSlice = createSlice({
	name: "timeSlider",
	initialState,
	reducers: {
		setTimeValue: (state, action: PayloadAction<number>) => {
			state.value = action.payload;
		},
	},
});

// Action creators are generated for each case reducer function
export const { setTimeValue } = timeSliderSlice.actions;

export const selectValue = (state: RootState) => state.timeSlider.value;

export default timeSliderSlice.reducer;

import { createSlice } from "@reduxjs/toolkit";

export const counterSlice = createSlice({
	name: "counter",
	initialState: {
		value: 1,
		optionPage: "",
	},
	reducers: {
		increment: (state) => {
			if (state.value < 5) {
				state.value += 1;
			}
		},
		decrement: (state) => {
			if (state.value > 1) {
				if (state.optionPage === "dp") {
					state.value = 3;
				} else {
					state.value -= 1;
				}
			}
		},
		incrementByAmount: (state, action) => {
			state.value = action.payload;
			if (action.payload === 4) {
				state.optionPage = "generalize";
			} else if (action.payload === 5) {
				state.optionPage = "dp";
			}
		},
	},
});

export const { increment, decrement, incrementByAmount } = counterSlice.actions;

export default counterSlice.reducer;

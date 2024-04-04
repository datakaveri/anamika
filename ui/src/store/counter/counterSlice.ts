import { createSlice } from "@reduxjs/toolkit";

export const counterSlice = createSlice({
	name: "counter",
	initialState: {
		value: 1,
		optionPage: "",
	},
	reducers: {
		increment: (state) => {
			if (state.value < 4) {
				state.value += 1;
			}
		},
		decrement: (state) => {
			if (state.value > 1) {
				if (state.optionPage === "dp") {
					state.value = 1;
				} else {
					state.value -= 1;
				}
			}
		},
		resets: (state)=> {
			state.value = 1;
		},
		
		incrementByAmount: (state, action) => {
			state.value = action.payload;
			if (action.payload === 2) {
				state.optionPage = "suppress";
			} else if (action.payload === 5) {
				state.optionPage = "dp";
			}
		},
	},
});

export const { increment, decrement, incrementByAmount, resets } = counterSlice.actions;

export default counterSlice.reducer;

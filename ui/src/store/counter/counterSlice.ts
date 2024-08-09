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
        decrement: (state, action) => {
            //const { data_type } = action.payload;
            if (state.value > 1) {
                /*
                if (state.value === 8) {
                    if (data_type === "medical") {
                        state.value = 1;
                    } else if (data_type === "spatioTemporal") {
                        state.value = 7;
                    }
                } else if (state.value === 6) {
                    state.value = 2;
                } else 
                */
                state.value -= 1;
            }
        },
        resets: (state) => {
            state.value = 1;
        },
        incrementByAmount: (state, action) => {
            state.value = action.payload;
            if (action.payload === 3) {
                state.optionPage = "DatasetPicker";
            } 
            /*
            else if (action.payload === 8) {
                state.optionPage = "dp";
            } else if (action.payload === 6) {
                state.optionPage = "spatio";
            }
            */
        },
    },
});

export const { increment, decrement, incrementByAmount, resets } = counterSlice.actions;

export default counterSlice.reducer;

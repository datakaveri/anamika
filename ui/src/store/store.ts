import { configureStore } from "@reduxjs/toolkit";
import counterReducer from "./counter/counterSlice";
import pipelineReducer from "./pipeline/pipelineSlice";

export const store = configureStore({
	reducer: {
		counter: counterReducer,
		pipeline: pipelineReducer,
	},
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

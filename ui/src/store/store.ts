import { configureStore } from "@reduxjs/toolkit";
import counterReducer from "./counter/counterSlice";
import pipelineReducer from "./pipeline/pipelineSlice";
import getDatasetReducer from "./getDataset/getDatasetSlice";
import timeSliderReducer from "./timeSlider/timeSliderSlice";

export const store = configureStore({
	reducer: {
		counter: counterReducer,
		pipeline: pipelineReducer,
		getDataset: getDatasetReducer,
		timeSlider: timeSliderReducer,
	},
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

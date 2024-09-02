import { configureStore } from "@reduxjs/toolkit";
import counterReducer from "./counter/counterSlice";
import pipelineReducer from "./pipeline/pipelineSlice";
import getDatasetReducer from "./getDataset/getDatasetSlice";
import timeSliderReducer from "./timeSlider/timeSliderSlice";
import snackbarReducer from "./snackbar/snackbarSlice";
import getInferenceSlice from "./getInference/getInferenceSlice";
import getDatasetListSlice from "./getDatasetList/getDatasetListSlice";
import epsilonSliderSlice from "./epsilonSlider/epsilonSliderSlice";

export const store = configureStore({
	reducer: {
		counter: counterReducer,
		pipeline: pipelineReducer,
		getDataset: getDatasetReducer,
		timeSlider: timeSliderReducer,
		snackbar: snackbarReducer,
		getInference: getInferenceSlice,
		getDatasetList: getDatasetListSlice,
		epsilonSlider: epsilonSliderSlice,
	},
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

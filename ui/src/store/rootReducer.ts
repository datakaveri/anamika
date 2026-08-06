import { combineReducers } from "redux";
import counterReducer from "./counter/counterSlice";
import pipelineReducer from "./pipeline/pipelineSlice";
import getDatasetReducer from "./getDataset/getDatasetSlice";
import timeSliderReducer from "./timeSlider/timeSliderSlice";
import snackbarReducer from "./snackbar/snackbarSlice";
import getInferenceSlice from "./getInference/getInferenceSlice";
import getDatasetListSlice from "./getDatasetList/getDatasetListSlice";
import epsilonSliderSlice from "./epsilonSlider/epsilonSliderSlice";
import teePipelineSlice from "./teePipeline/teePipelineSlice";
import customDatasetListSlice from "./customDatasetList/customDatasetListSlice";
import datasetColumnsSlice from "./datasetColumns/datasetColumnsSlice";
import datasetColumnTypesSlice from "./datasetColumnTypes/datasetColumnTypesSlice";
import localDatasetSlice from "./localDataset/localDatasetSlice";
import jwtReducer from "./fetchJWT/fetchJWTSlice";
import attestationStatusReducer from "./attestationStatus/attestationStatusSlice";
import sendBundleToTeeReducer from "./sendBundleToTee/sendBundleToTeeSlice";
import deployEnclaveReducer from "./runTEE/deployEnclaveSlice";
import encryptionReducer from "./encryption/encryptionSlice";
import fileSelectionReducer from "./fileSelection/fileSelectionSlice";
import outputReducer from "./output/outputSlice";
import jwtManagementReducer from "./jwtManagement/jwtManagementSlice";
import authReducer from "./auth/authSlice";
import sendJwtsToAuthBackendReducer from "./sendJwtsToAuthBackend/sendJwtsToAuthBackendSlice";
import skaldPassReducer from "./skaldPass/skaldPassSlice";
import blobUrlsReducer from "./blobUrls/blobUrlsSlice";
import privacyAssistantReducer from "./privacyAssistant/privacyAssistantSlice";
import directUploadReducer from "./directUpload/directUploadSlice";

const rootReducer = combineReducers({
	counter: counterReducer,
	pipeline: pipelineReducer,
	getDataset: getDatasetReducer,
	timeSlider: timeSliderReducer,
	snackbar: snackbarReducer,
	getInference: getInferenceSlice,
	getDatasetList: getDatasetListSlice,
	epsilonSlider: epsilonSliderSlice,
	teePipeline: teePipelineSlice,
	customDatasetList: customDatasetListSlice,
	datasetColumns: datasetColumnsSlice,
	datasetColumnTypes: datasetColumnTypesSlice,
	localDataset: localDatasetSlice,
	jwt: jwtReducer,
	attestationStatus: attestationStatusReducer,
	sendBundleToTee: sendBundleToTeeReducer,
	deployEnclave: deployEnclaveReducer,
	encryption: encryptionReducer,
	fileSelection: fileSelectionReducer,
	output: outputReducer,
	jwtManagement: jwtManagementReducer,
	auth: authReducer,
	sendJwtsToAuthBackend: sendJwtsToAuthBackendReducer,
	skaldPass: skaldPassReducer,
	blobUrls: blobUrlsReducer,
	privacyAssistant: privacyAssistantReducer,
	directUpload: directUploadReducer,
});

export default rootReducer;

import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import type { RootState } from "../store";
import type { DirectUploadStatus } from "@/types/directUploadTypes";

/**
 * State for the "upload full dataset to the enclave" data source.
 *
 * The CryptoKeys themselves deliberately do NOT live here — Redux state should
 * stay serialisable, and the keys belong in IndexedDB where they survive a
 * reload and can be stored non-extractable. This slice only tracks progress and
 * the identifiers the rest of the flow needs.
 */
export interface DirectUploadState {
	/** True when the user chose "upload full dataset", regardless of progress. */
	enabled: boolean;
	status: DirectUploadStatus;
	uploadId: string | null;
	datasetRef: string | null;
	/** Run id used as AAD for the output container; set when the bundle is sent. */
	runId: string | null;
	sentBytes: number;
	totalBytes: number;
	chunkIndex: number;
	totalChunks: number;
	error: string | null;
	/** An interrupted upload found in IndexedDB and offered for resume. */
	resumableUploadId: string | null;
}

const initialState: DirectUploadState = {
	enabled: false,
	status: "idle",
	uploadId: null,
	datasetRef: null,
	runId: null,
	sentBytes: 0,
	totalBytes: 0,
	chunkIndex: 0,
	totalChunks: 0,
	error: null,
	resumableUploadId: null,
};

export const directUploadSlice = createSlice({
	name: "directUpload",
	initialState,
	reducers: {
		setDirectUploadEnabled(state, action: PayloadAction<boolean>) {
			state.enabled = action.payload;
			if (!action.payload) {
				return { ...initialState };
			}
		},
		setDirectUploadStatus(state, action: PayloadAction<DirectUploadStatus>) {
			state.status = action.payload;
			if (action.payload === "preparing" || action.payload === "uploading") {
				state.error = null;
			}
		},
		setDirectUploadSession(
			state,
			action: PayloadAction<{ uploadId: string; totalChunks: number; totalBytes: number }>
		) {
			state.uploadId = action.payload.uploadId;
			state.totalChunks = action.payload.totalChunks;
			state.totalBytes = action.payload.totalBytes;
		},
		setDirectUploadProgress(
			state,
			action: PayloadAction<{ sentBytes: number; chunkIndex: number }>
		) {
			state.sentBytes = action.payload.sentBytes;
			state.chunkIndex = action.payload.chunkIndex;
		},
		setDirectUploadSucceeded(
			state,
			action: PayloadAction<{ datasetRef: string; bytes: number }>
		) {
			state.status = "succeeded";
			state.datasetRef = action.payload.datasetRef;
			state.sentBytes = action.payload.bytes;
			state.error = null;
			state.resumableUploadId = null;
		},
		setDirectUploadError(state, action: PayloadAction<string>) {
			state.status = "failed";
			state.error = action.payload;
		},
		setDirectUploadCancelled(state) {
			state.status = "cancelled";
			state.error = null;
		},
		setDirectUploadRunId(state, action: PayloadAction<string>) {
			state.runId = action.payload;
		},
		setResumableUploadId(state, action: PayloadAction<string | null>) {
			state.resumableUploadId = action.payload;
		},
		/** Clear progress for a fresh attempt, but stay in direct-upload mode. */
		restartDirectUpload() {
			return { ...initialState, enabled: true };
		},
		resetDirectUpload() {
			return { ...initialState };
		},
	},
});

export const {
	setDirectUploadEnabled,
	setDirectUploadStatus,
	setDirectUploadSession,
	setDirectUploadProgress,
	setDirectUploadSucceeded,
	setDirectUploadError,
	setDirectUploadCancelled,
	setDirectUploadRunId,
	setResumableUploadId,
	restartDirectUpload,
	resetDirectUpload,
} = directUploadSlice.actions;

export const getDirectUpload = (state: RootState) => state.directUpload;
export const getIsDirectUpload = (state: RootState) => state.directUpload.enabled;
export const getDirectUploadStatus = (state: RootState) => state.directUpload.status;
export const getDirectDatasetRef = (state: RootState) => state.directUpload.datasetRef;

export default directUploadSlice.reducer;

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

const blankState: DirectUploadState = {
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

/**
 * Survive a reload.
 *
 * Without this, `enabled` is lost on any refresh and the bundle silently falls
 * back to the blobUrls defaults — which are a real Azure blob
 * (synthetic_profiles.csv.enc) and a real output container. Both are valid URLs,
 * so nothing complains: the run succeeds, but against the WRONG DATASET and via
 * the normal output path, with no `enclave://download` to trigger direct mode.
 *
 * That failure is invisible at every step, which is exactly why it needs to be
 * impossible rather than merely unlikely.
 */
const PERSIST_KEY = "spider.directUploadState";

function loadPersisted(): DirectUploadState {
	try {
		const raw = sessionStorage.getItem(PERSIST_KEY);
		if (!raw) return { ...blankState };
		const saved = JSON.parse(raw) as Partial<DirectUploadState>;
		if (!saved || typeof saved !== "object" || !saved.enabled) return { ...blankState };
		return {
			...blankState,
			enabled: true,
			status: saved.status ?? "idle",
			uploadId: saved.uploadId ?? null,
			datasetRef: saved.datasetRef ?? null,
			runId: saved.runId ?? null,
			totalBytes: saved.totalBytes ?? 0,
			totalChunks: saved.totalChunks ?? 0,
			sentBytes: saved.status === "succeeded" ? saved.totalBytes ?? 0 : 0,
		};
	} catch {
		return { ...blankState };
	}
}

function persist(state: DirectUploadState): void {
	try {
		if (!state.enabled) {
			sessionStorage.removeItem(PERSIST_KEY);
			return;
		}
		sessionStorage.setItem(
			PERSIST_KEY,
			JSON.stringify({
				enabled: state.enabled,
				status: state.status,
				uploadId: state.uploadId,
				datasetRef: state.datasetRef,
				runId: state.runId,
				totalBytes: state.totalBytes,
				totalChunks: state.totalChunks,
			})
		);
	} catch {
		/* private mode / storage full — persistence is best-effort */
	}
}

const initialState: DirectUploadState = loadPersisted();

export const directUploadSlice = createSlice({
	name: "directUpload",
	initialState,
	reducers: {
		setDirectUploadEnabled(state, action: PayloadAction<boolean>) {
			state.enabled = action.payload;
			if (!action.payload) {
				sessionStorage.removeItem(PERSIST_KEY);
				return { ...blankState };
			}
			persist(state);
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
			persist(state);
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
			persist(state);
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
			persist(state);
		},
		setResumableUploadId(state, action: PayloadAction<string | null>) {
			state.resumableUploadId = action.payload;
		},
		/** Clear progress for a fresh attempt, but stay in direct-upload mode. */
		restartDirectUpload() {
			const next = { ...blankState, enabled: true };
			persist(next);
			return next;
		},
		resetDirectUpload() {
			sessionStorage.removeItem(PERSIST_KEY);
			return { ...blankState };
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

import type { LocalDatasetFormat } from "@/store/localDataset/localDatasetSlice";

/** Scheme the enclave uses to tell a direct upload apart from an Azure blob URL. */
export const ENCLAVE_UPLOAD_SCHEME = "enclave://upload/";
/** Sentinel output container value meaning "encrypt to the browser's key". */
export const ENCLAVE_DOWNLOAD_SENTINEL = "enclave://download";
/** Sentinel key vault value — direct mode has no Azure key vault. */
export const ENCLAVE_NO_KEYVAULT = "enclave://none";

export type DirectUploadStatus =
	| "idle"
	| "preparing"
	| "uploading"
	| "finalizing"
	| "succeeded"
	| "failed"
	| "cancelled";

export interface DirectUploadProgress {
	sentBytes: number;
	totalBytes: number;
	chunkIndex: number;
	totalChunks: number;
	/** Bytes per second over the last chunk, or null before the first completes. */
	bytesPerSecond: number | null;
}

/** Response of POST /enclave/upload/init */
export interface UploadInitResponse {
	upload_id: string;
	expires_at?: string;
}

/** Response of GET /enclave/upload/{id}/status */
export interface UploadStatusResponse {
	received_chunks: number[];
	total_chunks: number;
	expires_at?: string;
}

/** Response of POST /enclave/upload/{id}/complete */
export interface UploadCompleteResponse {
	dataset_ref: string;
	bytes: number;
	sha256_verified: boolean;
}

/** Header of the encrypted output container the enclave writes to blob storage. */
export interface OutputContainerHeader {
	filename: string;
	content_type: string;
	total_bytes: number;
	chunk_size: number;
	total_chunks: number;
	/** base64, 12 bytes */
	base_iv: string;
	/** hex sha256 of each plaintext chunk, in index order */
	chunk_digests: string[];
	/** hex sha256 of the concatenated raw chunk digests */
	plaintext_sha256: string;
	/** AAD session id — the run this output belongs to */
	run_id: string;
}

/** Worker inbound messages */
export type DatasetUploadRequest =
	| {
			type: "start";
			file: File;
			format: LocalDatasetFormat;
			teePublicKeyPem: string;
			accessToken: string;
			teeBaseUrl: string;
			chunkSize: number;
			retries: number;
			chunkTimeoutMs: number;
			/** Present when resuming a session that survived a reload. */
			resume?: {
				uploadId: string;
				baseIv: number[];
				datasetKey: CryptoKey;
				outputKey: CryptoKey;
				chunkDigests: string[];
				alreadyReceived: number[];
				totalChunks: number;
			};
	  }
	| { type: "cancel" };

/** Worker outbound messages */
export type DatasetUploadResponse =
	| { type: "session"; uploadId: string; baseIv: number[]; datasetKey: CryptoKey; outputKey: CryptoKey; totalChunks: number; teeKeyFingerprint: string }
	| { type: "chunk-done"; index: number; digestHex: string }
	| { type: "progress"; progress: DirectUploadProgress }
	| { type: "success"; uploadId: string; datasetRef: string; bytes: number }
	| { type: "cancelled" }
	| { type: "error"; error: string };

/** Output-download worker inbound/outbound */
export type OutputDownloadRequest = {
	type: "download";
	downloadUrl: string;
	accessToken: string;
	outputKey: CryptoKey;
};

export type OutputDownloadResponse =
	| { type: "progress"; receivedBytes: number; totalBytes: number | null }
	| { type: "success"; blob: Blob; filename: string; bytes: number }
	| { type: "error"; error: string };

/** Persisted in IndexedDB so an in-flight upload survives a page reload. */
export interface PendingUploadRecord {
	uploadId: string;
	runId: string | null;
	fileName: string;
	fileSize: number;
	fileLastModified: number;
	format: LocalDatasetFormat;
	/** sha256 of the first previewBytes — identity check on re-selection. */
	headDigest: string;
	chunkSize: number;
	totalChunks: number;
	baseIv: number[];
	/** Non-extractable: usable for crypto, never readable as bytes by JS. */
	datasetKey: CryptoKey;
	outputKey: CryptoKey;
	chunkDigests: string[];
	sentIndices: number[];
	/** Identifies which enclave keypair this upload was encrypted to. */
	teeKeyFingerprint: string;
	createdAt: number;
	updatedAt: number;
}

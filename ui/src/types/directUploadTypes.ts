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

/**
 * Response of POST /jobs/{job_id}/upload/init.
 *
 * No id is returned: the job_id issued at job creation IS the upload id, and is
 * also the AAD session id. There is no second identifier in this flow.
 */
export interface UploadInitResponse {
	expires_at?: string;
}

/** Response of GET /jobs/{job_id}/upload/status */
export interface UploadStatusResponse {
	received_chunks: number[];
	total_chunks: number;
	expires_at?: string;
}

/** Response of POST /jobs/{job_id}/upload/complete — the job is queued from here. */
export interface UploadCompleteResponse {
	state: string;
	queue_position?: number;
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
	/** AAD session id — the job this output belongs to */
	run_id: string;
}

/** Worker inbound messages */
export type DatasetUploadRequest =
	| {
			type: "start";
			file: File;
			format: LocalDatasetFormat;
			/**
			 * Server-issued job id. Doubles as the AAD session id — see chunkAad.
			 * The worker no longer mints an id of its own, and must not: the AAD is
			 * computed before any enclave is chosen, so job_id is the only
			 * identifier that exists at encryption time.
			 */
			jobId: string;
			/**
			 * AES-GCM handle for the chunks, non-extractable. Generated on the main
			 * thread because the same key had to be Fernet-wrapped for the config and
			 * RSA-wrapped for every enclave before the job could be created.
			 */
			datasetKey: CryptoKey;
			baseIv: number[];
			/** The three Fernet-encrypted URLs, sent with /upload/init. */
			urlsCiphertext: {
				blobUrl: string;
				keyVaultUrl: string;
				outputContainerUrl: string;
			};
			accessToken: string;
			teeBaseUrl: string;
			chunkSize: number;
			retries: number;
			chunkTimeoutMs: number;
			/** Present when resuming a session that survived a reload. */
			resume?: {
				chunkDigests: string[];
				alreadyReceived: number[];
				totalChunks: number;
			};
	  }
	| { type: "cancel" };

/** Worker outbound messages */
export type DatasetUploadResponse =
	| { type: "session"; jobId: string; totalChunks: number }
	| { type: "chunk-done"; index: number; digestHex: string }
	| { type: "progress"; progress: DirectUploadProgress }
	| { type: "success"; jobId: string; state: string; queuePosition: number | null }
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
	/** The job id — also the AAD session id and the upload id. */
	jobId: string;
	/**
	 * The IndexedDB key: the pendingUploads store was created with keyPath
	 * "uploadId" (src/utils/idb.ts). Until 2026-11-26 records carried only
	 * jobId, so every idbPut failed with a DataError that idbSafe swallowed and
	 * resume-after-reload never had anything to resume from. Always equal to
	 * jobId, so the existing idbDelete(STORE_PENDING_UPLOADS, jobId) calls keep
	 * working. Kept as a field rather than changing the keyPath, because a
	 * keyPath change needs a DB version bump and store migration.
	 */
	uploadId: string;
	fileName: string;
	fileSize: number;
	/**
	 * Present when the upload is a folder bundle. A folder cannot be re-selected
	 * with the file picker, and the bundle is rebuilt from it before the identity
	 * check — so resume has to know which of the two to ask for.
	 */
	folder?: { name: string; fileCount: number };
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
	/** The three Fernet-encrypted URLs, replayed if /upload/init must be redone. */
	urlsCiphertext: {
		blobUrl: string;
		keyVaultUrl: string;
		outputContainerUrl: string;
	};
	createdAt: number;
	updatedAt: number;
}

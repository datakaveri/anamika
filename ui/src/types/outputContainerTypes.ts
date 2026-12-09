/**
 * Shape of the encrypted output container the enclave writes to blob storage,
 * and the worker messages used to fetch and decrypt it.
 *
 * Produced by write_output_container() in the enclave reference implementation;
 * the reader in OutputDecrypt/outputDownloadWorker.ts matches it byte-for-byte.
 */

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


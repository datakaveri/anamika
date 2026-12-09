export interface EncryptionRequest {
	type: 'encrypt';
	config: ArrayBuffer;
	blobUrl: string;
	keyVaultUrl: string;
	outputContainerUrl: string;
	teePublicKey: string;
}

export interface EncryptionResponse {
	type: 'success' | 'error';
	bundle?: {
		encryptedFiles: {
			config: string;
		};
		encryptedUrls: {
			blobUrl: string;
			keyVaultUrl: string;
			outputContainerUrl: string;
		};
		encryptedFernetKey: string;
		/**
		 * Per-run output key, so the enclave can encrypt the result to something
		 * only THIS browser can read. Wrapped with the same attested RSA key as the
		 * Fernet config key — no shared secret ever reaches the browser.
		 */
		outputWrappedKey: string;
		/** base64, 12 bytes — base IV for the output container's AES-GCM chunks. */
		outputBaseIv: string;
		/** Binds the output container's AAD to this run. */
		runId: string;
	};
	/** Non-extractable; usable for decryption but its bytes can never be read. */
	outputKey?: CryptoKey;
	error?: string;
}


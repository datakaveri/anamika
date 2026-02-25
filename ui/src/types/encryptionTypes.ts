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
	};
	error?: string;
}


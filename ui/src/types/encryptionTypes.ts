export interface EncryptionRequest {
	type: 'encrypt';
	sshKey: ArrayBuffer;
	symmetricKey: ArrayBuffer;
	config: ArrayBuffer;
	teePublicKey: string;
}

export interface EncryptionResponse {
	type: 'success' | 'error';
	bundle?: {
		encryptedFiles: {
			sshKey: string;
			symmetricKey: string;
			config: string;
		};
		encryptedFernetKey: string;
	};
	error?: string;
}


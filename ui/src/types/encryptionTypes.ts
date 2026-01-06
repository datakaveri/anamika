export interface EncryptionRequest {
	type: 'encrypt';
	sshKey: ArrayBuffer;
	symmetricKey: ArrayBuffer;
	config: ArrayBuffer;
	sshConfig: ArrayBuffer;
	teePublicKey: string;
}

export interface EncryptionResponse {
	type: 'success' | 'error';
	bundle?: {
		encryptedFiles: {
			sshKey: string;
			symmetricKey: string;
			config: string;
			sshConfig: string;
		};
		encryptedFernetKey: string;
	};
	error?: string;
}


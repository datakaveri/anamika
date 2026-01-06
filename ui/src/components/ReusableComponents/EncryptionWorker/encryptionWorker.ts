//Encryption Web Worker

import {
	generateFernetKey,
	encryptWithFernet,
	importRSAPublicKey,
	encryptWithRSA,
	arrayBufferToBase64,
	zeroArrayBuffer,
} from '@/utils/cryptoUtils';
import { validateArrayBufferNotEmpty, validateArrayBufferNotAllNulls } from '@/utils/fileUtils';
import type { EncryptionRequest, EncryptionResponse } from '@/types/encryptionTypes';

function validateBuffer(buffer: ArrayBuffer | null | undefined, name: string): void {
	validateArrayBufferNotEmpty(buffer, name);
	validateArrayBufferNotAllNulls(buffer!, name);
}

async function performEncryption(
	request: EncryptionRequest
): Promise<EncryptionResponse> {
	let fernetKeyBytes: Uint8Array | null = null;
	
	try {
		validateBuffer(request.sshKey, 'SSH key');
		validateBuffer(request.symmetricKey, 'Symmetric key');
		validateBuffer(request.config, 'Config');
		validateBuffer(request.sshConfig, 'SSH config');

		// Step 1: Generate a symmetric Key
		fernetKeyBytes = generateFernetKey();

		// Step 2: Encrypt all four files with the symmetric key
		const encryptedSSH = await encryptWithFernet(request.sshKey, fernetKeyBytes);
		const encryptedSymmetric = await encryptWithFernet(
			request.symmetricKey,
			fernetKeyBytes
		);
		const encryptedConfig = await encryptWithFernet(request.config, fernetKeyBytes);
		const encryptedSshConfig = await encryptWithFernet(request.sshConfig, fernetKeyBytes);

		// Step 3: Import TEE's RSA public key
		const rsaPublicKey = await importRSAPublicKey(request.teePublicKey);

		// Step 4: Encrypt the Fernet key with public key
		const fernetKeyBuffer = fernetKeyBytes.buffer.slice(
			fernetKeyBytes.byteOffset,
			fernetKeyBytes.byteOffset + fernetKeyBytes.byteLength
		) as ArrayBuffer;
		const encryptedFernetKey = await encryptWithRSA(
			fernetKeyBuffer,
			rsaPublicKey
		);

		// Step 5: Prepare final response
		const response: EncryptionResponse = {
			type: 'success',
			bundle: {
				encryptedFiles: {
					sshKey: encryptedSSH,
					symmetricKey: encryptedSymmetric,
					config: encryptedConfig,
					sshConfig: encryptedSshConfig,
				},
				encryptedFernetKey: arrayBufferToBase64(encryptedFernetKey),
			},
		};

		return response;
	} catch (error) {
		return {
			type: 'error',
			error: error instanceof Error ? error.message : 'Unknown encryption error',
		};
	} finally {
		try {
			zeroArrayBuffer(request.sshKey);
			zeroArrayBuffer(request.symmetricKey);
			zeroArrayBuffer(request.config);
			zeroArrayBuffer(request.sshConfig);
			if (fernetKeyBytes) {
				fernetKeyBytes.fill(0);
			}
		} catch {
		}
	}
}

//Worker message handler
self.onmessage = async (event: MessageEvent<EncryptionRequest>) => {
	if (event.data.type !== 'encrypt') {
		self.postMessage({
			type: 'error',
			error: 'Unknown message type',
		});
		self.close();
		return;
	}

	try {
		const response = await performEncryption(event.data);
		self.postMessage(response);
	} catch (error) {
		self.postMessage({
			type: 'error',
			error: error instanceof Error ? error.message : 'Unhandled error',
		});
	}

	// Close the worker
	self.close();
};
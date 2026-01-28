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
	let blobUrlBuffer: Uint8Array | null = null;
	let keyVaultUrlBuffer: Uint8Array | null = null;
	
	try {
		validateBuffer(request.config, 'Config');

		if (!request.blobUrl || !request.blobUrl.trim()) {
			throw new Error('Blob URL is required');
		}
		if (!request.keyVaultUrl || !request.keyVaultUrl.trim()) {
			throw new Error('Key Vault URL is required');
		}

		fernetKeyBytes = generateFernetKey();

		const encryptedConfig = await encryptWithFernet(request.config, fernetKeyBytes);

		blobUrlBuffer = new TextEncoder().encode(request.blobUrl.trim());
		const encryptedBlobUrl = await encryptWithFernet(blobUrlBuffer.buffer as ArrayBuffer, fernetKeyBytes);
		
		keyVaultUrlBuffer = new TextEncoder().encode(request.keyVaultUrl.trim());
		const encryptedKeyVaultUrl = await encryptWithFernet(keyVaultUrlBuffer.buffer as ArrayBuffer, fernetKeyBytes);

		const rsaPublicKey = await importRSAPublicKey(request.teePublicKey);

		const fernetKeyBuffer = fernetKeyBytes.buffer.slice(
			fernetKeyBytes.byteOffset,
			fernetKeyBytes.byteOffset + fernetKeyBytes.byteLength
		) as ArrayBuffer;
		const encryptedFernetKey = await encryptWithRSA(
			fernetKeyBuffer,
			rsaPublicKey
		);

		const response: EncryptionResponse = {
			type: 'success',
			bundle: {
				encryptedFiles: {
					config: encryptedConfig,
				},
				encryptedUrls: {
					blobUrl: encryptedBlobUrl,
					keyVaultUrl: encryptedKeyVaultUrl,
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
			zeroArrayBuffer(request.config);
			if (blobUrlBuffer) {
				blobUrlBuffer.fill(0);
				zeroArrayBuffer(blobUrlBuffer.buffer as ArrayBuffer);
			}
			if (keyVaultUrlBuffer) {
				keyVaultUrlBuffer.fill(0);
				zeroArrayBuffer(keyVaultUrlBuffer.buffer as ArrayBuffer);
			}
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
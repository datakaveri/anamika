import type { EncryptionResponse } from '@/types/encryptionTypes';
import type { FileMetadata } from '@/types/fileTypes';
import { validateFileBuffer, validateUrl } from '@/utils/fileUtils';
import { getErrorMessage } from '@/utils/fileUtils';

const ENCRYPTION_TIMEOUT_MS = 30000;

// Use Vite's worker import syntax with ?worker suffix for proper bundling
import EncryptionWorker from './encryptionWorker.ts?worker';

function createEncryptionWorker(): Worker {
	try {
		return new EncryptionWorker();
	} catch (workerError) {
		try {
			const workerUrl = new URL('./encryptionWorker.ts', import.meta.url);
			return new Worker(workerUrl, { type: 'module' });
		} catch (fallbackError) {
			throw new Error(`Failed to create encryption worker: ${getErrorMessage(workerError)}`);
		}
	}
}

export function validateEncryptionFiles(
	config: FileMetadata | null
): void {
	if (!config?.arrayBuffer) {
		throw new Error('Config file is empty or invalid');
	}

	validateFileBuffer(config.arrayBuffer, config.fileName, 'Config');
}

export function validateUrls(
	blobUrl: string | null,
	keyVaultUrl: string | null,
	outputContainerUrl: string | null
): void {
	if (!blobUrl || !blobUrl.trim()) {
		throw new Error('Blob URL is required');
	}
	if (!keyVaultUrl || !keyVaultUrl.trim()) {
		throw new Error('Key Vault URL is required');
	}
	if (!outputContainerUrl || !outputContainerUrl.trim()) {
		throw new Error('Output container URL is required');
	}

	if (!validateUrl(blobUrl)) {
		throw new Error('Invalid blob URL format');
	}
	if (!validateUrl(keyVaultUrl)) {
		throw new Error('Invalid key vault URL format');
	}
	if (!validateUrl(outputContainerUrl)) {
		throw new Error('Invalid output container URL format');
	}
}

export async function encryptFiles(
	config: FileMetadata,
	blobUrl: string,
	keyVaultUrl: string,
	outputContainerUrl: string,
	teePublicKey: string
): Promise<EncryptionResponse> {
	validateEncryptionFiles(config);
	validateUrls(blobUrl, keyVaultUrl, outputContainerUrl);

	const worker = createEncryptionWorker();

	return new Promise<EncryptionResponse>((resolve, reject) => {
		const timeout = setTimeout(() => {
			worker.terminate();
			reject(new Error(`Encryption timeout (${ENCRYPTION_TIMEOUT_MS / 1000}s)`));
		}, ENCRYPTION_TIMEOUT_MS);

		worker.onmessage = (event: MessageEvent<EncryptionResponse>) => {
			clearTimeout(timeout);
			resolve(event.data);
		};

		worker.onerror = (error) => {
			clearTimeout(timeout);
			reject(new Error(`Worker error: ${error.message || 'Unknown worker error'}`));
		};

		worker.onmessageerror = () => {
			clearTimeout(timeout);
			reject(new Error('Worker message error - data could not be serialized'));
		};

		worker.postMessage(
			{
				type: 'encrypt',
				config: config.arrayBuffer!,
				blobUrl: blobUrl.trim(),
				keyVaultUrl: keyVaultUrl.trim(),
				outputContainerUrl: outputContainerUrl.trim(),
				teePublicKey: teePublicKey.trim(),
			},
			[config.arrayBuffer!]
		);
	});
}

export function createEncryptedBundle(
	result: EncryptionResponse['bundle'],
	config: FileMetadata
) {
	if (!result) {
		throw new Error('Encryption result is missing');
	}

	return {
		version: '1.0',
		timestamp: new Date().toISOString(),
		encryption: {
			algorithm: 'Fernet',
			keyWrapping: 'RSA-OAEP-SHA256',
			description:
			'Config and URLs encrypted with Fernet, key wrapped with RSA. Output encrypted with AES-256-GCM under outputWrappedKey.',
		},
		payload: {
			encryptedFiles: {
				config: result.encryptedFiles.config,
			},
			encryptedUrls: {
				blobUrl: result.encryptedUrls.blobUrl,
				keyVaultUrl: result.encryptedUrls.keyVaultUrl,
				outputContainerUrl: result.encryptedUrls.outputContainerUrl,
			},
			wrappedKey: result.encryptedFernetKey,
			// Output direction: the enclave encrypts the anonymised result to this
			// key so the browser can display it. runId binds the output container's
			// AAD to this run.
			outputWrappedKey: result.outputWrappedKey,
			outputBaseIv: result.outputBaseIv,
			runId: result.runId,
		},
		metadata: {
			fileNames: {
				config: config.fileName,
			},
			originalSizes: {
				config: config.fileSize,
			},
		},
	};
}


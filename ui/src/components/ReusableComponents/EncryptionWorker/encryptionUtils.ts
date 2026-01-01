import type { EncryptionResponse } from '@/types/encryptionTypes';
import type { FileMetadata } from '@/types/fileTypes';
import { validateFileBuffer } from '@/utils/fileUtils';
import { getErrorMessage } from '@/utils/fileUtils';

const ENCRYPTION_TIMEOUT_MS = 30000;
const WORKER_PATH = './encryptionWorker.ts';

function createEncryptionWorker(): Worker {
	try {
		return new Worker(
			new URL(WORKER_PATH, import.meta.url),
			{ type: 'module' }
		);
	} catch (workerError) {
		throw new Error(`Failed to create encryption worker: ${getErrorMessage(workerError)}`);
	}
}

export function validateEncryptionFiles(
	sshKey: FileMetadata | null,
	symmetricKey: FileMetadata | null,
	config: FileMetadata | null,
	sshConfig: FileMetadata | null
): void {
	if (!sshKey?.arrayBuffer) {
		throw new Error('SSH key file is empty or invalid');
	}
	if (!symmetricKey?.arrayBuffer) {
		throw new Error('Symmetric key file is empty or invalid');
	}
	if (!config?.arrayBuffer) {
		throw new Error('Config file is empty or invalid');
	}
	if (!sshConfig?.arrayBuffer) {
		throw new Error('SSH config file is empty or invalid');
	}

	validateFileBuffer(sshKey.arrayBuffer, sshKey.fileName, 'SSH key');
	validateFileBuffer(symmetricKey.arrayBuffer, symmetricKey.fileName, 'Symmetric key');
	validateFileBuffer(config.arrayBuffer, config.fileName, 'Config');
	validateFileBuffer(sshConfig.arrayBuffer, sshConfig.fileName, 'SSH config');
}

export async function encryptFiles(
	sshKey: FileMetadata,
	symmetricKey: FileMetadata,
	config: FileMetadata,
	sshConfig: FileMetadata,
	teePublicKey: string
): Promise<EncryptionResponse> {
	validateEncryptionFiles(sshKey, symmetricKey, config, sshConfig);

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
				sshKey: sshKey.arrayBuffer!,
				symmetricKey: symmetricKey.arrayBuffer!,
				config: config.arrayBuffer!,
				sshConfig: sshConfig.arrayBuffer!,
				teePublicKey: teePublicKey.trim(),
			},
			[
				sshKey.arrayBuffer!,
				symmetricKey.arrayBuffer!,
				config.arrayBuffer!,
				sshConfig.arrayBuffer!,
			]
		);
	});
}

export function createEncryptedBundle(
	result: EncryptionResponse['bundle'],
	files: {
		sshKey: FileMetadata;
		symmetricKey: FileMetadata;
		config: FileMetadata;
		sshConfig: FileMetadata;
	}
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
			description: 'Files encrypted with Fernet, key wrapped with RSA',
		},
		payload: {
			encryptedFiles: {
				sshKey: result.encryptedFiles.sshKey,
				symmetricKey: result.encryptedFiles.symmetricKey,
				config: result.encryptedFiles.config,
				sshConfig: result.encryptedFiles.sshConfig,
			},
			wrappedKey: result.encryptedFernetKey,
		},
		metadata: {
			fileNames: {
				sshKey: files.sshKey.fileName,
				symmetricKey: files.symmetricKey.fileName,
				config: files.config.fileName,
				sshConfig: files.sshConfig.fileName,
			},
			originalSizes: {
				sshKey: files.sshKey.fileSize,
				symmetricKey: files.symmetricKey.fileSize,
				config: files.config.fileSize,
				sshConfig: files.sshConfig.fileSize,
			},
		},
	};
}


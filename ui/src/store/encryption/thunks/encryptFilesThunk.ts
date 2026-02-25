import { createAsyncThunk } from '@reduxjs/toolkit';
import { encryptFiles, createEncryptedBundle} from '@/components/ReusableComponents/EncryptionWorker/encryptionUtils';
import type { FileMetadata } from '@/types/fileTypes';

interface EncryptFilesParams {
	config: FileMetadata;
	blobUrl: string;
	keyVaultUrl: string;
	outputContainerUrl: string;
	teePublicKey: string;
}

export const encryptFilesThunk = createAsyncThunk(
	'encryption/encryptFiles',
	async ({ config, blobUrl, keyVaultUrl, outputContainerUrl, teePublicKey }: EncryptFilesParams) => {
		const result = await encryptFiles(config, blobUrl, keyVaultUrl, outputContainerUrl, teePublicKey);

		if (result.type === 'success' && result.bundle) {
			const finalBundle = createEncryptedBundle(result.bundle, config);

			const bundleJson = JSON.stringify(finalBundle, null, 2);
			return {
				bundle: bundleJson,
				bundleObject: finalBundle,
				size: bundleJson.length,
			};
		} else {
			throw new Error(result.error || 'Encryption failed');
		}
	}
);


import { createAsyncThunk } from '@reduxjs/toolkit';
import { encryptFiles, createEncryptedBundle } from '@/components/ReusableComponents/EncryptionWorker/encryptionUtils';
import type { FileMetadata } from '@/types/fileTypes';

interface EncryptFilesParams {
	sshKey: FileMetadata;
	symmetricKey: FileMetadata;
	config: FileMetadata;
	sshConfig: FileMetadata;
	teePublicKey: string;
}

export const encryptFilesThunk = createAsyncThunk(
	'encryption/encryptFiles',
	async ({ sshKey, symmetricKey, config, sshConfig, teePublicKey }: EncryptFilesParams) => {
		const result = await encryptFiles(sshKey, symmetricKey, config, sshConfig, teePublicKey);

		if (result.type === 'success' && result.bundle) {
			const finalBundle = createEncryptedBundle(result.bundle, {
				sshKey,
				symmetricKey,
				config,
				sshConfig,
			});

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


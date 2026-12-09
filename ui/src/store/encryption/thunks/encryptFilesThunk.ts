import { createAsyncThunk } from '@reduxjs/toolkit';
import { encryptFiles, createEncryptedBundle} from '@/components/ReusableComponents/EncryptionWorker/encryptionUtils';
import type { FileMetadata } from '@/types/fileTypes';
import { idbPut, idbSafe, STORE_OUTPUT_KEYS } from '@/utils/idb';

/** Where the Output page looks for the current run's id after a reload. */
export const RUN_ID_KEY = 'spider.outputRunId';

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

			// Park the output key against its run id. It is non-extractable, so this
			// stores a usable handle without ever exposing key bytes — and it has to
			// outlive Redux, since the pipeline runs for minutes and the user may
			// reload before the result is ready.
			await idbSafe(
				() =>
					idbPut(STORE_OUTPUT_KEYS, {
						runId: result.bundle!.runId,
						key: result.outputKey,
						createdAt: Date.now(),
					}),
				undefined
			);
			sessionStorage.setItem(RUN_ID_KEY, result.bundle.runId);

			const bundleJson = JSON.stringify(finalBundle, null, 2);
			return {
				bundle: bundleJson,
				bundleObject: finalBundle,
				size: bundleJson.length,
				runId: result.bundle.runId,
			};
		} else {
			throw new Error(result.error || 'Encryption failed');
		}
	}
);


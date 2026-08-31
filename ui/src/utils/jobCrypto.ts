import {
	generateAesKey,
	generateBaseIv,
	importAesGcmKey,
	importRSAPublicKey,
	encryptWithRSA,
	encryptWithFernet,
	arrayBufferToBase64,
} from "./cryptoUtils";
import type { VerifiedTee, WrappedKeyEntry } from "@/types/fleetTypes";

/**
 * Key material for one job.
 *
 * ONE data key, not two. It is used both as the Fernet key for the config and
 * URLs and as the AES-256-GCM key for the dataset chunks — the enclave derives
 * both from the single value it unwraps, so splitting them here would leave it
 * unable to read one half of what we send. (Fernet uses the two 16-byte halves
 * for AES-CBC and HMAC; AES-GCM uses all 32. Both are defined on the same 32
 * bytes, which is what makes the sharing work.)
 *
 * The output key is genuinely separate. The browser encrypts the input under the
 * data key and the enclave encrypts the result under the output key; if those
 * were the same key, two independent parties would be choosing nonces for it and
 * a base-IV collision would be catastrophic AES-GCM nonce reuse.
 */
export interface JobKeyMaterial {
	/** AES-GCM handle for chunk encryption. Non-extractable. */
	datasetKey: CryptoKey;
	/** AES-GCM handle for decrypting the enclave's output. Non-extractable. */
	outputKey: CryptoKey;
	baseIv: Uint8Array;
	outputBaseIv: Uint8Array;
	/**
	 * Fernet-encrypts under the same data key, for values that are not known
	 * until after the job exists (the URLs, which embed the job_id).
	 *
	 * A closure rather than the raw key: it keeps one copy in one place instead
	 * of handing the key around, and dispose() is the single point that clears it.
	 */
	fernet: (plaintext: ArrayBuffer) => Promise<string>;
	/**
	 * Wrap this job's keys for one enclave, after the fact.
	 *
	 * Needed only by the cold-start path, where no enclave was attested at submit
	 * time and the scheduler picks one after the job queues. RSA-OAEP needs the
	 * raw key bytes, which the AES-GCM handles cannot give back — they are
	 * non-extractable — so the material holds its own copy until dispose().
	 *
	 * That copy is the reason the cold path cannot offer "close your tab": the
	 * key has to stay in this page's memory until an enclave is assigned. The
	 * warm path disposes immediately after job creation and keeps the property.
	 */
	wrapFor: (publicKeyPem: string) => Promise<{ wrapped_key: string; output_wrapped_key: string }>;
	/** Zeroes the retained raw key copies. Call as soon as no wrap can be needed. */
	dispose: () => void;
}

export interface BuiltJobKeys {
	material: JobKeyMaterial;
	configCiphertext: string;
	wrappedKeys: Record<string, WrappedKeyEntry>;
	baseIvB64: string;
	outputBaseIvB64: string;
}

function bytesToBase64(bytes: Uint8Array): string {
	return arrayBufferToBase64(
		bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
	);
}

/**
 * Generate the job's keys, encrypt the config, and wrap the keys for every
 * verified enclave.
 *
 * Wrapping for the whole fleet up front is what lets the user close the tab: the
 * scheduler can hand the job to whichever enclave frees up first, because it
 * already holds a copy of the key sealed to that enclave. Wrapping for one
 * enclave would put the browser back on the critical path, waiting to be asked
 * for the key of whichever enclave was eventually chosen.
 *
 * Each wrap is an RSA-OAEP operation on 32 bytes — microseconds. Wrapping for
 * five enclaves costs nothing worth optimising away.
 */
export async function buildJobKeys(
	configBuffer: ArrayBuffer,
	verifiedTees: VerifiedTee[]
): Promise<BuiltJobKeys> {
	if (verifiedTees.length === 0) {
		throw new Error("No attested enclave to encrypt to.");
	}

	let dataKeyRaw: Uint8Array | null = generateAesKey();
	let outputKeyRaw: Uint8Array | null = generateAesKey();
	const baseIv = generateBaseIv();
	const outputBaseIv = generateBaseIv();

	try {
		const configCiphertext = await encryptWithFernet(configBuffer, dataKeyRaw);

		const wrappedKeys: Record<string, WrappedKeyEntry> = {};
		for (const tee of verifiedTees) {
			const rsaKey = await importRSAPublicKey(tee.publicKeyPem);
			wrappedKeys[tee.teeId] = {
				key_fingerprint: tee.keyFingerprint,
				wrapped_key: arrayBufferToBase64(await encryptWithRSA(dataKeyRaw, rsaKey)),
				output_wrapped_key: arrayBufferToBase64(await encryptWithRSA(outputKeyRaw, rsaKey)),
			};
		}

		const datasetKey = await importAesGcmKey(dataKeyRaw, ["encrypt"]);
		const outputKey = await importAesGcmKey(outputKeyRaw, ["decrypt"]);

		// Retained for post-creation work (URL encryption, and a late wrap on the
		// cold path), then zeroed by dispose(). Copied because the caller's
		// buffers are zeroed in the finally block below.
		let retainedDataKey: Uint8Array | null = new Uint8Array(dataKeyRaw);
		let retainedOutputKey: Uint8Array | null = new Uint8Array(outputKeyRaw);

		const material: JobKeyMaterial = {
			datasetKey,
			outputKey,
			baseIv,
			outputBaseIv,
			fernet: async (plaintext: ArrayBuffer) => {
				if (!retainedDataKey) {
					throw new Error("Job key material has already been disposed.");
				}
				return encryptWithFernet(plaintext, retainedDataKey);
			},
			wrapFor: async (publicKeyPem: string) => {
				if (!retainedDataKey || !retainedOutputKey) {
					throw new Error("Job key material has already been disposed.");
				}
				const rsaKey = await importRSAPublicKey(publicKeyPem);
				return {
					wrapped_key: arrayBufferToBase64(await encryptWithRSA(retainedDataKey, rsaKey)),
					output_wrapped_key: arrayBufferToBase64(
						await encryptWithRSA(retainedOutputKey, rsaKey)
					),
				};
			},
			dispose: () => {
				retainedDataKey?.fill(0);
				retainedOutputKey?.fill(0);
				retainedDataKey = null;
				retainedOutputKey = null;
			},
		};

		return {
			material,
			configCiphertext,
			wrappedKeys,
			baseIvB64: bytesToBase64(baseIv),
			outputBaseIvB64: bytesToBase64(outputBaseIv),
		};
	} finally {
		dataKeyRaw?.fill(0);
		outputKeyRaw?.fill(0);
		dataKeyRaw = null;
		outputKeyRaw = null;
	}
}

/**
 * The three URLs, Fernet-encrypted under the job's data key.
 *
 * For an upload-mode job `blobUrl` must read `enclave://upload/<job_id>`, which
 * is why this cannot be folded into job creation: the job_id does not exist
 * until the server has answered.
 */
export async function encryptJobUrls(
	material: JobKeyMaterial,
	urls: { blobUrl: string; keyVaultUrl: string; outputContainerUrl: string }
): Promise<{ blobUrl: string; keyVaultUrl: string; outputContainerUrl: string }> {
	const enc = new TextEncoder();
	const [blobUrl, keyVaultUrl, outputContainerUrl] = await Promise.all([
		material.fernet(enc.encode(urls.blobUrl).buffer as ArrayBuffer),
		material.fernet(enc.encode(urls.keyVaultUrl).buffer as ArrayBuffer),
		material.fernet(enc.encode(urls.outputContainerUrl).buffer as ArrayBuffer),
	]);
	return { blobUrl, keyVaultUrl, outputContainerUrl };
}

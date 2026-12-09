import {
	generateAesKey,
	generateBaseIv,
	importAesGcmKey,
	importRSAPublicKey,
	encryptWithRSA,
	encryptWithFernet,
	arrayBufferToBase64,
} from "./cryptoUtils";
import type { VerifiedMiddleware } from "@/types/fleetTypes";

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
	/** Zeroes the retained raw key copy. Called as soon as the job is created. */
	dispose: () => void;
}

export interface BuiltJobKeys {
	material: JobKeyMaterial;
	configCiphertext: string;
	/** base64, 256 bytes of RSA-OAEP-SHA256 output, for the middleware's key. */
	wrappedKey: string;
	outputWrappedKey: string;
	baseIvB64: string;
	outputBaseIvB64: string;
}

function bytesToBase64(bytes: Uint8Array): string {
	return arrayBufferToBase64(
		bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
	);
}

/**
 * Generate the job's keys, encrypt the config, and wrap both keys for the
 * middleware.
 *
 * ONE wrap, to ONE recipient. The browser used to wrap once per processing
 * enclave, because it had to cover every machine that might be chosen before any
 * had been. The middleware now runs in its own confidential VM and attests the
 * processing enclave itself at dispatch, so the browser's counterparty is fixed
 * and known at submit time — and the tab can close the moment the upload ends.
 *
 * `middleware.publicKeyPem` MUST be the key taken from the verified attestation
 * token, not the `public_key` field beside it. See fetchAttestationApi.
 */
export async function buildJobKeys(
	configBuffer: ArrayBuffer,
	middleware: VerifiedMiddleware
): Promise<BuiltJobKeys> {
	if (!middleware?.publicKeyPem) {
		throw new Error("No attested middleware identity to encrypt to.");
	}

	let dataKeyRaw: Uint8Array | null = generateAesKey();
	let outputKeyRaw: Uint8Array | null = generateAesKey();
	const baseIv = generateBaseIv();
	const outputBaseIv = generateBaseIv();

	try {
		const configCiphertext = await encryptWithFernet(configBuffer, dataKeyRaw);

		const rsaKey = await importRSAPublicKey(middleware.publicKeyPem);
		const wrappedKey = arrayBufferToBase64(await encryptWithRSA(dataKeyRaw, rsaKey));
		const outputWrappedKey = arrayBufferToBase64(await encryptWithRSA(outputKeyRaw, rsaKey));

		const datasetKey = await importAesGcmKey(dataKeyRaw, ["encrypt"]);
		const outputKey = await importAesGcmKey(outputKeyRaw, ["decrypt"]);

		// Retained only until the URLs are encrypted — they embed the job_id, which
		// does not exist until the job has been created. Copied because the
		// caller's buffers are zeroed in the finally block below.
		let retainedDataKey: Uint8Array | null = new Uint8Array(dataKeyRaw);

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
			dispose: () => {
				retainedDataKey?.fill(0);
				retainedDataKey = null;
			},
		};

		return {
			material,
			configCiphertext,
			wrappedKey,
			outputWrappedKey,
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

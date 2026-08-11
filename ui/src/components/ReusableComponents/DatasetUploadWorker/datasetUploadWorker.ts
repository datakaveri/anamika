/**
 * Direct dataset upload worker.
 *
 * ALL encryption happens here, never on the main thread — both so the UI stays
 * responsive during a multi-minute upload and so dataset plaintext never touches
 * the main-thread heap.
 *
 * MEMORY DISCIPLINE (peak must stay at 2 x chunkSize; see
 * docs/direct-dataset-upload-plan.md section 3.3). Every rule below is
 * load-bearing — the budget is met exactly at the WebCrypto floor, with no
 * headroom to absorb one extra live copy:
 *
 *   1. Slice inside the worker. file.slice() is lazy; .arrayBuffer() materialises
 *      bytes exactly once per chunk, here.
 *   2. Concurrency 1. Await each chunk's PUT before slicing the next. No
 *      Promise.all over chunks, no prefetch.
 *   3. Zero and release the plaintext the instant encryption returns, BEFORE the
 *      upload starts — the network round trip is the longest phase of the cycle
 *      and plaintext must not be alive for it.
 *   4. Zero key material in a finally block on every exit path.
 *   5. Raw Uint8Array bodies. No Blob wrapping, no FormData, and above all no
 *      base64 (a base64'd 64 MiB chunk is ~179 MB as UTF-16 on its own).
 *   6. Retry re-derives. A failed chunk is re-sliced and re-encrypted from the
 *      File rather than kept around for a retry that may never come.
 *   7. No accumulators. Only the 32-byte-per-chunk digest list grows.
 */

import {
	generateAesKey,
	generateBaseIv,
	importAesGcmKey,
	importRSAPublicKey,
	encryptWithRSA,
	encryptChunkAesGcm,
	deriveChunkNonce,
	chunkAad,
	chunkDigestRoot,
	sha256Hex,
	arrayBufferToBase64,
	teePublicKeyFingerprint,
	zeroArrayBuffer,
} from "@/utils/cryptoUtils";
import type {
	DatasetUploadRequest,
	DatasetUploadResponse,
	UploadInitResponse,
	UploadCompleteResponse,
} from "@/types/directUploadTypes";

let cancelled = false;
let activeXhr: XMLHttpRequest | null = null;

function post(msg: DatasetUploadResponse) {
	self.postMessage(msg);
}

function bytesToBase64(bytes: Uint8Array): string {
	return arrayBufferToBase64(
		bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
	);
}

class CancelledError extends Error {
	constructor() {
		super("cancelled");
		this.name = "CancelledError";
	}
}

/** An error that retrying cannot fix — retrying just delays the report. */
class TerminalError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "TerminalError";
	}
}

function assertNotCancelled() {
	if (cancelled) throw new CancelledError();
}

/** Reads a middleware/enclave error body, which uses {title, description}. */
async function errorMessage(res: Response, fallback: string): Promise<string> {
	try {
		const body = await res.json();
		return body?.description || body?.title || fallback;
	} catch {
		return fallback;
	}
}

async function postJson<T>(
	url: string,
	accessToken: string,
	body: unknown,
	what: string
): Promise<T> {
	const res = await fetch(url, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${accessToken}`,
		},
		body: JSON.stringify(body),
	});
	if (!res.ok) {
		throw new Error(await errorMessage(res, `${what} failed (HTTP ${res.status})`));
	}
	return (await res.json()) as T;
}

/**
 * PUT one encrypted chunk.
 *
 * XMLHttpRequest rather than fetch: fetch has no upload-progress event, and at
 * 64 MiB chunks a fetch-based progress bar would advance in ~50% jumps on a
 * 100 MB file. xhr.upload.onprogress gives byte-level progress within a chunk,
 * which is what makes a multi-minute upload feel responsive. It also gives a
 * clean abort() for cancellation.
 */
function putChunk(
	url: string,
	accessToken: string,
	digestHex: string,
	body: Uint8Array,
	timeoutMs: number,
	onProgress: (bytesSentThisChunk: number) => void
): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		activeXhr = xhr;
		xhr.open("PUT", url, true);
		xhr.timeout = timeoutMs;
		xhr.setRequestHeader("Content-Type", "application/octet-stream");
		xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
		xhr.setRequestHeader("X-Chunk-SHA256", digestHex);

		xhr.upload.onprogress = (e) => onProgress(e.loaded);
		xhr.onload = () => {
			activeXhr = null;
			if (xhr.status >= 200 && xhr.status < 300) {
				resolve();
				return;
			}
			let description = `Chunk upload failed (HTTP ${xhr.status})`;
			if (xhr.status === 413) {
				// nginx returns an HTML error page here, not the middleware's JSON, so
				// there is nothing useful to parse — say what it actually means.
				description =
					`The server rejected this ${Math.round(body.length / 1024 / 1024)} MB chunk as too large ` +
					`(HTTP 413). Its upload body limit is below the configured chunk size.`;
				reject(new TerminalError(description));
				return;
			} else {
				try {
					const parsed = JSON.parse(xhr.responseText);
					description = parsed?.description || parsed?.title || description;
				} catch {
					/* non-JSON error body — keep the status-based message */
				}
			}
			reject(new Error(description));
		};
		xhr.onerror = () => {
			activeXhr = null;
			reject(new Error("Network error while uploading chunk"));
		};
		xhr.ontimeout = () => {
			activeXhr = null;
			reject(new Error(`Chunk upload timed out after ${Math.round(timeoutMs / 1000)}s`));
		};
		xhr.onabort = () => {
			activeXhr = null;
			reject(new CancelledError());
		};

		xhr.send(body as unknown as XMLHttpRequestBodyInit);
	});
}

async function withRetries<T>(
	attempts: number,
	label: string,
	run: () => Promise<T>
): Promise<T> {
	let lastError: unknown;
	for (let attempt = 0; attempt < attempts; attempt++) {
		assertNotCancelled();
		try {
			return await run();
		} catch (e) {
			if (e instanceof CancelledError) throw e;
			// A 413 will fail identically every time — surface it immediately.
			if (e instanceof TerminalError) throw new Error(`${label}: ${e.message}`);
			lastError = e;
			if (attempt < attempts - 1) {
				// Exponential backoff: 1s, 2s, 4s...
				await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
			}
		}
	}
	const detail = lastError instanceof Error ? lastError.message : String(lastError);
	throw new Error(`${label}: ${detail}`);
}

async function run(req: Extract<DatasetUploadRequest, { type: "start" }>) {
	const { file, format, teePublicKeyPem, accessToken, teeBaseUrl, chunkSize } = req;
	const base = `${teeBaseUrl}/enclave/upload`;

	let datasetKeyRaw: Uint8Array | null = null;
	let outputKeyRaw: Uint8Array | null = null;

	try {
		let uploadId: string;
		let baseIv: Uint8Array;
		let datasetKey: CryptoKey;
		let outputKey: CryptoKey;
		let totalChunks: number;
		let chunkDigests: string[];
		let alreadyReceived: Set<number>;

		const fingerprint = await teePublicKeyFingerprint(teePublicKeyPem);

		if (req.resume) {
			// Resuming: keys and IV come back from IndexedDB as non-extractable
			// CryptoKeys. We never had — and never need — their raw bytes again.
			uploadId = req.resume.uploadId;
			baseIv = new Uint8Array(req.resume.baseIv);
			datasetKey = req.resume.datasetKey;
			outputKey = req.resume.outputKey;
			totalChunks = req.resume.totalChunks;
			chunkDigests = [...req.resume.chunkDigests];
			alreadyReceived = new Set(req.resume.alreadyReceived);
		} else {
			totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
			chunkDigests = new Array<string>(totalChunks).fill("");
			alreadyReceived = new Set<number>();
			baseIv = generateBaseIv();

			// Two independent keys, both generated at session start and both wrapped
			// to the attested enclave key:
			//   datasetKey - browser encrypts the input with it
			//   outputKey  - enclave encrypts the result with it, browser decrypts
			// Separate keys, not one, because the browser and the enclave would
			// otherwise both be encrypting under the same key and a base-IV collision
			// would mean catastrophic AES-GCM nonce reuse. Two keys removes the
			// entire failure class for the cost of one extra RSA block.
			datasetKeyRaw = generateAesKey();
			outputKeyRaw = generateAesKey();
			const outputBaseIv = generateBaseIv();

			const rsaKey = await importRSAPublicKey(teePublicKeyPem);
			const wrappedKey = arrayBufferToBase64(await encryptWithRSA(datasetKeyRaw, rsaKey));
			const outputWrappedKey = arrayBufferToBase64(await encryptWithRSA(outputKeyRaw, rsaKey));

			datasetKey = await importAesGcmKey(datasetKeyRaw, ["encrypt"]);
			outputKey = await importAesGcmKey(outputKeyRaw, ["decrypt"]);
			datasetKeyRaw.fill(0);
			outputKeyRaw.fill(0);
			datasetKeyRaw = null;
			outputKeyRaw = null;

			assertNotCancelled();
			const init = await postJson<UploadInitResponse>(
				`${base}/init`,
				accessToken,
				{
					filename: file.name,
					format,
					content_type: file.type || "application/octet-stream",
					total_bytes: file.size,
					chunk_size: chunkSize,
					total_chunks: totalChunks,
					cipher: "AES-256-GCM",
					key_wrap: "RSA-OAEP-SHA256",
					wrapped_key: wrappedKey,
					base_iv: bytesToBase64(baseIv),
					output_wrapped_key: outputWrappedKey,
					output_base_iv: bytesToBase64(outputBaseIv),
				},
				"Upload init"
			);
			uploadId = init.upload_id;
		}

		post({
			type: "session",
			uploadId,
			baseIv: Array.from(baseIv),
			datasetKey,
			outputKey,
			totalChunks,
			teeKeyFingerprint: fingerprint,
		});

		let sentBytes = 0;
		for (const index of alreadyReceived) {
			sentBytes += Math.min(chunkSize, file.size - index * chunkSize);
		}

		for (let index = 0; index < totalChunks; index++) {
			assertNotCancelled();

			if (alreadyReceived.has(index) && chunkDigests[index]) {
				continue;
			}

			const start = index * chunkSize;
			const end = Math.min(start + chunkSize, file.size);
			const chunkBytes = end - start;
			const baseSentBytes = sentBytes;
			let digestHex = "";

			await withRetries(req.retries, `Chunk ${index + 1}/${totalChunks}`, async () => {
				// Re-slice and re-encrypt on every attempt. Holding a spare copy for
				// retry would break rule 3 above; the CPU cost is paid only on failure.
				let plaintext: Uint8Array | null = new Uint8Array(
					await file.slice(start, end).arrayBuffer()
				);
				let ciphertext: Uint8Array | null = null;
				try {
					assertNotCancelled();
					digestHex = await sha256Hex(plaintext as unknown as BufferSource);

					ciphertext = await encryptChunkAesGcm(
						datasetKey,
						deriveChunkNonce(baseIv, index),
						chunkAad(uploadId, index, totalChunks),
						plaintext as unknown as BufferSource
					);

					// Peak memory is right here — both buffers live. Release the
					// plaintext before the network round trip begins.
					zeroArrayBuffer(plaintext.buffer as ArrayBuffer);
					plaintext = null;

					await putChunk(
						`${base}/${uploadId}/chunk/${index}`,
						accessToken,
						digestHex,
						ciphertext,
						req.chunkTimeoutMs,
						(loaded) => {
							post({
								type: "progress",
								progress: {
									sentBytes: baseSentBytes + Math.min(loaded, chunkBytes),
									totalBytes: file.size,
									chunkIndex: index,
									totalChunks,
									bytesPerSecond: null,
								},
							});
						}
					);
				} finally {
					if (plaintext) zeroArrayBuffer(plaintext.buffer as ArrayBuffer);
					if (ciphertext) zeroArrayBuffer(ciphertext.buffer as ArrayBuffer);
					plaintext = null;
					ciphertext = null;
				}
			});

			chunkDigests[index] = digestHex;
			sentBytes = baseSentBytes + chunkBytes;
			post({ type: "chunk-done", index, digestHex });
			post({
				type: "progress",
				progress: {
					sentBytes,
					totalBytes: file.size,
					chunkIndex: index,
					totalChunks,
					bytesPerSecond: null,
				},
			});
		}

		assertNotCancelled();

		if (chunkDigests.some((d) => !d)) {
			// Only reachable when resuming a session whose digest list was lost.
			// The root hash covers every chunk, so a missing digest cannot be
			// reconstructed without re-reading the file.
			throw new Error(
				"Chunk digest list is incomplete — this upload cannot be finalised. Start it again."
			);
		}

		const completed = await postJson<UploadCompleteResponse>(
			`${base}/${uploadId}/complete`,
			accessToken,
			{ plaintext_sha256: await chunkDigestRoot(chunkDigests) },
			"Upload finalisation"
		);

		post({
			type: "success",
			uploadId,
			datasetRef: completed.dataset_ref,
			bytes: completed.bytes,
		});
	} catch (e) {
		if (e instanceof CancelledError || cancelled) {
			post({ type: "cancelled" });
		} else {
			post({ type: "error", error: e instanceof Error ? e.message : String(e) });
		}
	} finally {
		if (datasetKeyRaw) datasetKeyRaw.fill(0);
		if (outputKeyRaw) outputKeyRaw.fill(0);
	}
}

/**
 * Catch anything that escapes the handlers above and report it over the message
 * channel. Without these, an error thrown outside a try/catch — or a rejected
 * promise in the async message handler — surfaces on the main thread as a bare
 * ErrorEvent, which in a module worker frequently carries an empty `message`.
 * That produces an unactionable "unknown" and hides the real cause.
 */
self.addEventListener("error", (event) => {
	const e = event as ErrorEvent;
	const where = e.filename ? ` (${e.filename}:${e.lineno}:${e.colno})` : "";
	const what = e.message || (e.error instanceof Error ? e.error.message : "") || "unknown error";
	post({ type: "error", error: `Upload worker crashed: ${what}${where}` });
});

self.addEventListener("unhandledrejection", (event) => {
	const reason = (event as PromiseRejectionEvent).reason;
	const what = reason instanceof Error ? reason.message : String(reason);
	post({ type: "error", error: `Upload worker crashed: ${what}` });
});

self.onmessage = async (event: MessageEvent<DatasetUploadRequest>) => {
	const data = event.data;
	if (data.type === "cancel") {
		cancelled = true;
		activeXhr?.abort();
		return;
	}
	if (data.type !== "start") {
		post({ type: "error", error: "Unknown message type" });
		return;
	}
	await run(data);
};

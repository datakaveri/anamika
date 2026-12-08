/**
 * Direct-mode output download worker.
 *
 * The enclave writes the anonymised result to blob storage encrypted under the
 * browser-generated `outputKey` (wrapped to the enclave at session start, so the
 * enclave can encrypt but the middleware and the storage account can only ever
 * see ciphertext). This worker streams that container down through the
 * middleware's authenticated proxy, decrypts it chunk by chunk, and hands back a
 * Blob the user can save.
 *
 * Container format written by the enclave (all integers big-endian):
 *
 *   magic       8 bytes   "SPIDROU1"
 *   header_len  4 bytes   uint32
 *   header      header_len bytes, UTF-8 JSON (OutputContainerHeader)
 *   per chunk:  4 bytes   uint32 ciphertext length
 *               N bytes   ciphertext || 16-byte GCM tag
 *
 * MEMORY: the decrypted file is never accumulated as ArrayBuffers. Each
 * plaintext chunk is wrapped in its own Blob and released immediately, so the JS
 * heap stays at ~2 x chunkSize regardless of output size; the browser manages
 * (and typically spills to disk) the Blob parts.
 */

import {
	decryptChunkAesGcm,
	deriveChunkNonce,
	chunkAad,
	chunkDigestRoot,
	sha256Hex,
	base64ToBytes,
	zeroArrayBuffer,
} from "@/utils/cryptoUtils";
import type {
	OutputContainerHeader,
	OutputDownloadRequest,
	OutputDownloadResponse,
} from "@/types/outputContainerTypes";

const MAGIC = "SPIDROU1";
const MAX_HEADER_BYTES = 1 << 20; // 1 MiB — generous; a 16-chunk digest list is ~1 KB

function post(msg: OutputDownloadResponse) {
	self.postMessage(msg);
}

/** Incremental reader over a ReadableStream, handing out exact byte counts. */
class StreamBuffer {
	private parts: Uint8Array[] = [];
	private size = 0;
	private done = false;
	received = 0;

	constructor(private reader: ReadableStreamDefaultReader<Uint8Array>) {}

	private async pull(): Promise<void> {
		const { value, done } = await this.reader.read();
		if (done) {
			this.done = true;
			return;
		}
		if (value && value.length) {
			this.parts.push(value);
			this.size += value.length;
			this.received += value.length;
		}
	}

	/** Reads exactly `n` bytes, or throws if the stream ends early. */
	async read(n: number): Promise<Uint8Array> {
		while (this.size < n && !this.done) {
			await this.pull();
		}
		if (this.size < n) {
			throw new Error("Encrypted output ended unexpectedly — the file may be truncated.");
		}
		const out = new Uint8Array(n);
		let offset = 0;
		while (offset < n) {
			const part = this.parts[0];
			const take = Math.min(part.length, n - offset);
			out.set(part.subarray(0, take), offset);
			if (take === part.length) {
				this.parts.shift();
			} else {
				this.parts[0] = part.subarray(take);
			}
			offset += take;
			this.size -= take;
		}
		return out;
	}

	async readUint32(): Promise<number> {
		const b = await this.read(4);
		return new DataView(b.buffer, b.byteOffset, 4).getUint32(0, false);
	}
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
	try {
		const body = await res.json();
		return body?.description || body?.title || fallback;
	} catch {
		return fallback;
	}
}

async function run(req: OutputDownloadRequest) {
	const res = await fetch(req.downloadUrl, {
		headers: { Authorization: `Bearer ${req.accessToken}` },
	});

	if (!res.ok) {
		if (res.status === 401) {
			throw new Error(
				await errorMessage(res, "Your session has expired — please sign in again.")
			);
		}
		if (res.status === 404 || res.status === 410) {
			throw new Error(
				await errorMessage(
					res,
					"The anonymised output is no longer available — it may have expired."
				)
			);
		}
		throw new Error(await errorMessage(res, `Download failed (HTTP ${res.status})`));
	}
	if (!res.body) {
		throw new Error("This browser did not provide a readable download stream.");
	}

	const totalBytes = Number(res.headers.get("Content-Length")) || null;
	const buf = new StreamBuffer(res.body.getReader());

	const magic = new TextDecoder().decode(await buf.read(8));
	if (magic !== MAGIC) {
		throw new Error(
			"The downloaded file is not an ANAMIKA encrypted output container. " +
				"The enclave may have written it in an older format."
		);
	}

	const headerLen = await buf.readUint32();
	if (headerLen === 0 || headerLen > MAX_HEADER_BYTES) {
		throw new Error(`Encrypted output header is out of range (${headerLen} bytes).`);
	}
	const header: OutputContainerHeader = JSON.parse(
		new TextDecoder().decode(await buf.read(headerLen))
	);

	const baseIv = base64ToBytes(header.base_iv);
	const parts: Blob[] = [];
	const digests: string[] = [];

	for (let index = 0; index < header.total_chunks; index++) {
		const ctLen = await buf.readUint32();
		let ciphertext: Uint8Array | null = await buf.read(ctLen);
		let plaintext: Uint8Array | null = null;
		try {
			plaintext = await decryptChunkAesGcm(
				req.outputKey,
				deriveChunkNonce(baseIv, index),
				chunkAad(header.run_id, index, header.total_chunks),
				ciphertext as unknown as BufferSource
			);
			zeroArrayBuffer(ciphertext.buffer as ArrayBuffer);
			ciphertext = null;

			const digest = await sha256Hex(plaintext as unknown as BufferSource);
			if (header.chunk_digests[index] && digest !== header.chunk_digests[index]) {
				throw new Error(
					`Integrity check failed on chunk ${index + 1} of ${header.total_chunks}.`
				);
			}
			digests.push(digest);

			// Hand the bytes to a Blob and drop our reference — this is what keeps
			// the heap flat regardless of how large the output is.
			parts.push(new Blob([plaintext as unknown as BlobPart]));
		} finally {
			if (ciphertext) zeroArrayBuffer(ciphertext.buffer as ArrayBuffer);
			if (plaintext) zeroArrayBuffer(plaintext.buffer as ArrayBuffer);
			ciphertext = null;
			plaintext = null;
		}

		post({ type: "progress", receivedBytes: buf.received, totalBytes });
	}

	if (header.plaintext_sha256) {
		const root = await chunkDigestRoot(digests);
		if (root !== header.plaintext_sha256) {
			throw new Error(
				"Integrity check failed: the reassembled output does not match the enclave's checksum."
			);
		}
	}

	const blob = new Blob(parts, {
		type: header.content_type || "application/octet-stream",
	});
	post({
		type: "success",
		blob,
		filename: header.filename || "anonymised-output",
		bytes: blob.size,
	});
}

self.onmessage = async (event: MessageEvent<OutputDownloadRequest>) => {
	if (event.data?.type !== "download") {
		post({ type: "error", error: "Unknown message type" });
		return;
	}
	try {
		await run(event.data);
	} catch (e) {
		// AES-GCM authentication failures surface as a bare OperationError with no
		// message, which is useless to a user — translate it.
		const raw = e instanceof Error ? e.message : String(e);
		const message =
			e instanceof Error && e.name === "OperationError"
				? "Could not decrypt the output. The decryption key for this run is missing or does not match."
				: raw || "Download failed";
		post({ type: "error", error: message });
	}
	self.close();
};

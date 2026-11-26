/**
 * Direct upload of sealed objects to Blob with the AO's SAS link.
 *
 * Same discipline as the existing resumable upload worker (XHR for byte-level
 * progress, per-object timeout, exponential backoff, explicit cancel, raw
 * Uint8Array bodies) but not the same code: that worker speaks the middleware's
 * /upload/init + /chunk/N + /complete protocol and derives chunk nonces, none of
 * which exists here. "Resumable" is object-granular instead: a sealed object is
 * an idempotent PUT, so a retry resends the same ciphertext (same nonce, same
 * bytes, so no nonce reuse) and objects that already succeeded are not resent.
 */

export class CancelledError extends Error {
	constructor() {
		super("cancelled");
		this.name = "CancelledError";
	}
}

/**
 * Blob answered 403: the SAS lapsed (about an hour) or was never valid. A
 * distinct type so the caller can ask the AO for a fresh link and carry on
 * instead of treating it as a failed upload.
 */
export class LinkExpiredError extends Error {
	constructor() {
		super("Blob refused the upload (HTTP 403): the upload link may have expired.");
		this.name = "LinkExpiredError";
	}
}

/**
 * Directory SAS `https://{acct}.blob.core.windows.net/{container}/staging/{job}?{sas}`
 * (contract) + object name -> `.../staging/{job}/{name}?{sas}`. Split at the
 * first `?`; the SAS is passed through untouched. Also used for the read-only
 * apply/ and measure/ links.
 */
export function childUrl(base: string, name: string): string {
	const q = base.indexOf("?");
	const dir = (q < 0 ? base : base.slice(0, q)).replace(/\/+$/, "");
	return `${dir}/${name.split("/").map(encodeURIComponent).join("/")}${q < 0 ? "" : base.slice(q)}`;
}

export interface PutOptions {
	retries?: number;
	timeoutMs?: number;
	onProgress?: (sent: number) => void;
	/** Lets the worker abort an in-flight XHR. */
	register?: (abort: () => void) => void;
	isCancelled?: () => boolean;
	/** Put Block / Put Block List are not Put Blob: no x-ms-blob-type, and the list is XML. */
	mode?: "blob" | "block";
	contentType?: string;
}

function putOnce(url: string, body: Uint8Array, o: PutOptions): Promise<void> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		o.register?.(() => xhr.abort());
		xhr.open("PUT", url, true);
		xhr.timeout = o.timeoutMs ?? 10 * 60_000;
		if (o.mode !== "block") xhr.setRequestHeader("x-ms-blob-type", "BlockBlob");
		xhr.setRequestHeader("x-ms-version", "2021-08-06");
		xhr.setRequestHeader("Content-Type", o.contentType ?? "application/octet-stream");
		xhr.upload.onprogress = (e) => o.onProgress?.(e.loaded);
		xhr.onload = () =>
			xhr.status >= 200 && xhr.status < 300
				? resolve()
				: reject(xhr.status === 403 ? new LinkExpiredError() : new Error(`Blob upload failed (HTTP ${xhr.status})`));
		xhr.onerror = () => reject(new Error("The upload lost its connection to storage (or storage CORS does not allow this origin)."));
		xhr.ontimeout = () => reject(new Error("Upload of one object timed out."));
		xhr.onabort = () => reject(new CancelledError());
		xhr.send(body as unknown as XMLHttpRequestBodyInit);
	});
}

export async function putObjectWithRetries(url: string, body: Uint8Array, o: PutOptions = {}): Promise<void> {
	const attempts = o.retries ?? 4;
	let last: unknown;
	for (let i = 0; i < attempts; i++) {
		if (o.isCancelled?.()) throw new CancelledError();
		try {
			return await putOnce(url, body, o);
		} catch (e) {
			if (e instanceof CancelledError || e instanceof LinkExpiredError) throw e; // an expired link will not heal
			last = e;
			if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
		}
	}
	throw last instanceof Error ? last : new Error(String(last));
}


// ---- Put Block / Put Block List ----------------------------------------------
// A sealed part is 32-64 MB. Sent as 4 MiB blocks, a dropped connection or a
// reload costs one block rather than the part, provided we remember which blocks
// Blob already holds (uploadProgress.ts). Uncommitted blocks sit in Blob until the
// Put Block List commits them (they are garbage-collected after a week), so
// nothing is visible to the job until the whole object is in.

export const BLOCK_SIZE = 4 * 1024 * 1024;

/** Block ids must be base64 and all the same length within a blob: six decimal digits, base64-encoded. */
export const blockId = (i: number) => btoa(String(i).padStart(6, "0"));

const withQuery = (url: string, extra: string) => `${url}${url.includes("?") ? "&" : "?"}${extra}`;

export const blockCount = (bytes: number, blockSize = BLOCK_SIZE) => Math.max(1, Math.ceil(bytes / blockSize));

export function blockListXml(count: number): string {
	let x = '<?xml version="1.0" encoding="utf-8"?><BlockList>';
	for (let i = 0; i < count; i++) x += `<Latest>${blockId(i)}</Latest>`;
	return x + "</BlockList>";
}

export interface BlockUploadOptions extends PutOptions {
	blockSize?: number;
	/** Blocks Blob already holds for exactly these bytes (same nonce, same ciphertext). */
	done?: ReadonlySet<number>;
	onBlockDone?: (index: number) => void;
	/** Injected in tests; defaults to the XHR PUT with retries. */
	put?: (url: string, body: Uint8Array, o: PutOptions) => Promise<void>;
}

/**
 * Upload `body` as blocks, skipping `done`, then commit. Only valid when `body`
 * is byte-identical to what produced `done`; the caller guarantees it by
 * re-sealing with the recorded nonce.
 */
export async function putObjectInBlocks(url: string, body: Uint8Array, o: BlockUploadOptions = {}): Promise<void> {
	const size = o.blockSize ?? BLOCK_SIZE;
	const put = o.put ?? putObjectWithRetries;
	const n = blockCount(body.length, size);
	for (let i = 0; i < n; i++) {
		if (o.isCancelled?.()) throw new CancelledError();
		if (o.done?.has(i)) continue;
		await put(withQuery(url, `comp=block&blockid=${encodeURIComponent(blockId(i))}`), body.subarray(i * size, Math.min(body.length, (i + 1) * size)), { ...o, mode: "block" });
		o.onBlockDone?.(i);
	}
	await put(withQuery(url, "comp=blocklist"), new TextEncoder().encode(blockListXml(n)), { ...o, mode: "block", contentType: "application/xml", onProgress: undefined });
}

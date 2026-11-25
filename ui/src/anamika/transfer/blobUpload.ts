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
}

function putOnce(url: string, body: Uint8Array, o: PutOptions): Promise<void> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		o.register?.(() => xhr.abort());
		xhr.open("PUT", url, true);
		xhr.timeout = o.timeoutMs ?? 10 * 60_000;
		xhr.setRequestHeader("x-ms-blob-type", "BlockBlob");
		xhr.setRequestHeader("x-ms-version", "2021-08-06");
		xhr.setRequestHeader("Content-Type", "application/octet-stream");
		xhr.upload.onprogress = (e) => o.onProgress?.(e.loaded);
		xhr.onload = () =>
			xhr.status >= 200 && xhr.status < 300
				? resolve()
				: reject(new Error(
					xhr.status === 403
						? "Blob refused the upload (HTTP 403): the upload link may have expired."
						: `Blob upload failed (HTTP ${xhr.status})`));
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
			if (e instanceof CancelledError) throw e;
			last = e;
			if (e instanceof Error && e.message.includes("403")) break; // an expired link will not heal
			if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
		}
	}
	throw last instanceof Error ? last : new Error(String(last));
}

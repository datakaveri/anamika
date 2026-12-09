import UploadWorker from "./uploadWorker.ts?worker";
import type { UploadResponse } from "./uploadWorker";
import type { PrepInput, PrepPlan, UploadedObject } from "../prep/bundlePrep";
import type { BundleManifest } from "../bundle/manifest";
import type { BundleKeys } from "../bundle/bundleCrypto";
import { LinkExpiredError } from "./blobUpload";
import type { ObjectProgress } from "./uploadProgress";
import { uploadStartMessage } from "./uploadMessage";

export interface BundleUpload {
	promise: Promise<UploadedObject[]>;
	cancel: () => void;
}

export interface UploadArgs {
	input: PrepInput; plan: PrepPlan; manifest: BundleManifest;
	keys: Pick<BundleKeys, "input" | "manifest">;
	uploadUrl: string;
	/** What an earlier run already put in Blob (empty for a first run). */
	progress?: Record<string, ObjectProgress>;
}

/**
 * Seal and PUT every object. CryptoKeys cross to the worker by structured clone
 * (non-extractable). Rejects with LinkExpiredError when Blob refuses the SAS, so
 * the caller can fetch a fresh one and call this again with the progress so far.
 */
export function uploadBundle(
	a: UploadArgs,
	onProgress?: (done: number, total: number) => void,
	onObject?: (p: ObjectProgress) => void
): BundleUpload {
	const worker = new UploadWorker();
	const promise = new Promise<UploadedObject[]>((resolve, reject) => {
		worker.onmessage = (e: MessageEvent<UploadResponse>) => {
			const m = e.data;
			if (m.type === "progress") return onProgress?.(m.done, m.total);
			if (m.type === "object") return onObject?.(m.progress);
			worker.terminate();
			if (m.type === "success") resolve(m.objects);
			else if (m.type === "cancelled") reject(new DOMException("Upload cancelled", "AbortError"));
			else if (m.type === "expired") reject(new LinkExpiredError());
			else reject(new Error(m.error));
		};
		worker.onerror = (ev) => {
			worker.terminate();
			reject(new Error(`Upload failed to start: ${ev.message || "worker error"}`));
		};
		worker.postMessage(uploadStartMessage(a));
	});
	return {
		promise,
		cancel: () => {
			worker.postMessage({ type: "cancel" });
			setTimeout(() => worker.terminate(), 2000);
		},
	};
}

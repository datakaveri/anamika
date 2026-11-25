import UploadWorker from "./uploadWorker.ts?worker";
import type { UploadResponse } from "./uploadWorker";
import type { PrepInput, PrepPlan, UploadedObject } from "../prep/bundlePrep";
import type { BundleManifest } from "../bundle/manifest";
import type { BundleKeys } from "../bundle/bundleCrypto";

export interface BundleUpload {
	promise: Promise<UploadedObject[]>;
	cancel: () => void;
}

/** Seal and PUT every object. CryptoKeys cross to the worker by structured clone (non-extractable). */
export function uploadBundle(
	a: { input: PrepInput; plan: PrepPlan; manifest: BundleManifest; keys: Pick<BundleKeys, "input" | "manifest">; uploadUrl: string },
	onProgress?: (done: number, total: number) => void
): BundleUpload {
	const worker = new UploadWorker();
	const promise = new Promise<UploadedObject[]>((resolve, reject) => {
		worker.onmessage = (e: MessageEvent<UploadResponse>) => {
			const m = e.data;
			if (m.type === "progress") return onProgress?.(m.done, m.total);
			worker.terminate();
			if (m.type === "success") resolve(m.objects);
			else if (m.type === "cancelled") reject(new DOMException("Upload cancelled", "AbortError"));
			else reject(new Error(m.error));
		};
		worker.onerror = (ev) => {
			worker.terminate();
			reject(new Error(`Upload failed to start: ${ev.message || "worker error"}`));
		};
		worker.postMessage({ type: "start", ...a });
	});
	return {
		promise,
		cancel: () => {
			worker.postMessage({ type: "cancel" });
			setTimeout(() => worker.terminate(), 2000);
		},
	};
}

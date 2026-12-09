import DownloadWorker from "./downloadWorker.ts?worker";
import type { DownloadRequest, DownloadResponse } from "./downloadWorker";
import type { DownloadResult } from "./download";

export function downloadInWorker(
	r: Omit<DownloadRequest, "type">,
	onProgress?: (done: number, total: number) => void
): Promise<DownloadResult> {
	const w = new DownloadWorker();
	return new Promise((resolve, reject) => {
		w.onmessage = (e: MessageEvent<DownloadResponse>) => {
			const m = e.data;
			if (m.type === "progress") return onProgress?.(m.done, m.total);
			w.terminate();
			if (m.type === "success") resolve(m);
			else reject(new Error(m.error));
		};
		w.onerror = (ev) => {
			w.terminate();
			reject(new Error(`Download failed to start: ${ev.message || "worker error"}`));
		};
		w.postMessage({ type: "download", ...r });
	});
}

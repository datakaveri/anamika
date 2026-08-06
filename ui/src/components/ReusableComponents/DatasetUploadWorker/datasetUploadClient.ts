/**
 * Main-thread wrappers around the direct-upload workers.
 *
 * The File handle is passed to the worker by structured clone, which clones a
 * reference to the underlying blob rather than its bytes — reading the file on
 * the main thread and postMessage-ing ArrayBuffers would put a full copy on both
 * sides and break the memory budget.
 *
 * Note the deliberate absence of a whole-job timeout. The existing
 * EncryptionWorker wraps its worker in a single 30s deadline, which is right for
 * encrypting a small config and wrong for a multi-minute upload. Per-chunk
 * timeouts live inside the worker instead; cancellation is explicit.
 */

import UploadWorker from "./datasetUploadWorker.ts?worker";
import DownloadWorker from "./outputDownloadWorker.ts?worker";
import type {
	DatasetUploadRequest,
	DatasetUploadResponse,
	OutputDownloadRequest,
	OutputDownloadResponse,
	DirectUploadProgress,
	PendingUploadRecord,
} from "@/types/directUploadTypes";

export interface UploadCallbacks {
	/** Fires once the session exists — persist the keys here so a reload can resume. */
	onSession: (session: Extract<DatasetUploadResponse, { type: "session" }>) => void;
	onChunkDone: (index: number, digestHex: string) => void;
	onProgress: (progress: DirectUploadProgress) => void;
}

export interface UploadHandle {
	promise: Promise<{ uploadId: string; datasetRef: string; bytes: number }>;
	cancel: () => void;
}

export function startDatasetUpload(
	request: Omit<Extract<DatasetUploadRequest, { type: "start" }>, "type">,
	callbacks: UploadCallbacks
): UploadHandle {
	const worker = new UploadWorker();
	let settled = false;

	const promise = new Promise<{ uploadId: string; datasetRef: string; bytes: number }>(
		(resolve, reject) => {
			worker.onmessage = (event: MessageEvent<DatasetUploadResponse>) => {
				const msg = event.data;
				switch (msg.type) {
					case "session":
						callbacks.onSession(msg);
						break;
					case "chunk-done":
						callbacks.onChunkDone(msg.index, msg.digestHex);
						break;
					case "progress":
						callbacks.onProgress(msg.progress);
						break;
					case "success":
						settled = true;
						resolve({ uploadId: msg.uploadId, datasetRef: msg.datasetRef, bytes: msg.bytes });
						worker.terminate();
						break;
					case "cancelled":
						settled = true;
						reject(new DOMException("Upload cancelled", "AbortError"));
						worker.terminate();
						break;
					case "error":
						settled = true;
						reject(new Error(msg.error));
						worker.terminate();
						break;
				}
			};
			worker.onerror = (e) => {
				if (settled) return;
				settled = true;
				reject(new Error(`Upload worker error: ${e.message || "unknown"}`));
				worker.terminate();
			};
		}
	);

	worker.postMessage({ type: "start", ...request } satisfies DatasetUploadRequest);

	return {
		promise,
		cancel: () => {
			if (settled) return;
			worker.postMessage({ type: "cancel" } satisfies DatasetUploadRequest);
			// Terminate after a grace period so the in-flight XHR gets aborted
			// cleanly and the worker can report "cancelled" first.
			setTimeout(() => worker.terminate(), 2000);
		},
	};
}

export function downloadEncryptedOutput(
	request: Omit<OutputDownloadRequest, "type">,
	onProgress: (receivedBytes: number, totalBytes: number | null) => void
): Promise<{ blob: Blob; filename: string; bytes: number }> {
	const worker = new DownloadWorker();
	return new Promise((resolve, reject) => {
		worker.onmessage = (event: MessageEvent<OutputDownloadResponse>) => {
			const msg = event.data;
			if (msg.type === "progress") {
				onProgress(msg.receivedBytes, msg.totalBytes);
			} else if (msg.type === "success") {
				resolve({ blob: msg.blob, filename: msg.filename, bytes: msg.bytes });
			} else {
				reject(new Error(msg.error));
			}
		};
		worker.onerror = (e) => reject(new Error(`Download worker error: ${e.message || "unknown"}`));
		worker.postMessage({ type: "download", ...request } satisfies OutputDownloadRequest);
	});
}

/** Triggers a browser save for an already-decrypted Blob. */
export function saveBlob(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	a.click();
	// Revoking synchronously can cancel the download in some browsers.
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Identity check before resuming onto a re-selected file.
 *
 * Not paranoia: each chunk is authenticated individually, so splicing chunks 0-1
 * of file A with chunks 2-3 of file B produces a dataset where every chunk passes
 * AES-GCM verification. Only the root hash catches it — at `complete`, after the
 * entire upload has already been paid for. This fails it in milliseconds.
 */
export async function fileMatchesRecord(
	file: File,
	record: PendingUploadRecord,
	headBytes: number,
	hashHead: (file: File, bytes: number) => Promise<string>
): Promise<boolean> {
	if (
		file.name !== record.fileName ||
		file.size !== record.fileSize ||
		file.lastModified !== record.fileLastModified
	) {
		return false;
	}
	return (await hashHead(file, headBytes)) === record.headDigest;
}

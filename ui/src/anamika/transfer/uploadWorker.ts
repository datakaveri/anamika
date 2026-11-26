/**
 * Seal and upload in one worker so a part exists as plaintext only inside this
 * worker, for the shortest time: read, hash-check, seal, zero, PUT, drop. One
 * part (plus its ciphertext) is alive at a time, never the dataset.
 *
 * Objects go up as 4 MiB blocks; every step is reported so the page can keep it
 * in IndexedDB and a reload resumes mid-part (see uploadProgress.ts).
 */
import { sealBundle, type PrepInput, type PrepPlan, type UploadedObject } from "../prep/bundlePrep";
import type { BundleManifest } from "../bundle/manifest";
import type { BundleKeys } from "../bundle/bundleCrypto";
import { CancelledError, LinkExpiredError } from "./blobUpload";
import { makeObjectSink, resumeFrom } from "./objectSink";
import type { ObjectProgress } from "./uploadProgress";

export type UploadRequest =
	| { type: "start"; input: PrepInput; plan: PrepPlan; manifest: BundleManifest; keys: Pick<BundleKeys, "input" | "manifest">; uploadUrl: string; progress?: Record<string, ObjectProgress> }
	| { type: "cancel" };
export type UploadResponse =
	| { type: "progress"; done: number; total: number; objectName: string }
	| { type: "object"; progress: ObjectProgress }
	| { type: "success"; objects: UploadedObject[] }
	| { type: "cancelled" }
	| { type: "expired" }
	| { type: "error"; error: string };

let cancelled = false;
let abortInflight: (() => void) | null = null;
const post = (m: UploadResponse) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<UploadRequest>) => {
	const d = e.data;
	if (d.type === "cancel") {
		cancelled = true;
		abortInflight?.();
		return;
	}
	try {
		const sink = makeObjectSink({
			uploadUrl: d.uploadUrl,
			progress: d.progress,
			report: (progress) => post({ type: "object", progress }),
			putOptions: { register: (a) => (abortInflight = a), isCancelled: () => cancelled },
		});
		const objects = await sealBundle(
			d.input, d.plan, d.manifest, d.keys, sink,
			(done, total) => post({ type: "progress", done, total, objectName: "part" }),
			undefined, resumeFrom(d.progress)
		);
		post({ type: "success", objects });
	} catch (err) {
		if (err instanceof CancelledError || cancelled) post({ type: "cancelled" });
		else if (err instanceof LinkExpiredError) post({ type: "expired" });
		else post({ type: "error", error: err instanceof Error ? err.message : String(err) });
	}
};

/**
 * Seal and upload in one worker so a part exists as plaintext only inside this
 * worker, for the shortest time: read, hash-check, seal, zero, PUT, drop. One
 * part (plus its ciphertext) is alive at a time, never the dataset.
 */
import { sealBundle, type PrepInput, type PrepPlan, type UploadedObject } from "../prep/bundlePrep";
import type { BundleManifest } from "../bundle/manifest";
import type { BundleKeys } from "../bundle/bundleCrypto";
import { CancelledError, childUrl, putObjectWithRetries } from "./blobUpload";

export type UploadRequest =
	| { type: "start"; input: PrepInput; plan: PrepPlan; manifest: BundleManifest; keys: Pick<BundleKeys, "input" | "manifest">; uploadUrl: string; skip?: string[] }
	| { type: "cancel" };
export type UploadResponse =
	| { type: "progress"; done: number; total: number; objectName: string }
	| { type: "success"; objects: UploadedObject[] }
	| { type: "cancelled" }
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
		const skip = new Set(d.skip ?? []);
		const objects = await sealBundle(
			d.input, d.plan, d.manifest, d.keys,
			async (o) => {
				if (skip.has(o.name)) return;
				await putObjectWithRetries(childUrl(d.uploadUrl, o.name), o.object, {
					register: (a) => (abortInflight = a),
					isCancelled: () => cancelled,
				});
			},
			(done, total) => post({ type: "progress", done, total, objectName: "part" })
		);
		post({ type: "success", objects });
	} catch (err) {
		if (err instanceof CancelledError || cancelled) post({ type: "cancelled" });
		else post({ type: "error", error: err instanceof Error ? err.message : String(err) });
	}
};

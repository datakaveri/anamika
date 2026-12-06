import type { UploadRequest } from "./uploadWorker";
import type { UploadArgs } from "./uploadClient";

/**
 * The worker's start message, built field by field. Callers hand uploadBundle the
 * whole object jobFlow gave them, which also carries the onObject callback, and a
 * function cannot cross postMessage (DataCloneError). Spreading the arguments sent
 * it anyway, so every browser upload failed before the first byte.
 */
export const uploadStartMessage = (a: UploadArgs): Extract<UploadRequest, { type: "start" }> => ({
	type: "start",
	input: a.input,
	plan: a.plan,
	manifest: a.manifest,
	keys: a.keys,
	uploadUrl: a.uploadUrl,
	progress: a.progress,
});

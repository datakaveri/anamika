/**
 * The upload worker's per-object behaviour, apart from the worker plumbing so it
 * can be tested: record the nonce, send blocks, skip what Blob already holds,
 * commit, and report each step so the page can persist it.
 */
import { NONCE_LEN } from "../bundle/bundleCrypto";
import type { ObjectSink, SealResume, UploadedObject } from "../prep/bundlePrep";
import { BLOCK_SIZE, childUrl, putObjectInBlocks, putObjectWithRetries, type PutOptions } from "./blobUpload";
import type { ObjectProgress } from "./uploadProgress";

// "ANAM" || version || nonce: the nonce of a sealed object is in its header.
const NONCE_AT = 5;
const sameBytes = (a: number[], b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export function resumeFrom(progress: Record<string, ObjectProgress> = {}): SealResume {
	const committed = new Map<string, UploadedObject>();
	for (const p of Object.values(progress)) if (p.committed) committed.set(p.name, { name: p.name, ...p.committed });
	return { committed, nonceFor: (n) => (progress[n] ? Uint8Array.from(progress[n].nonce) : undefined) };
}

export function makeObjectSink(a: {
	uploadUrl: string;
	progress?: Record<string, ObjectProgress>;
	report: (p: ObjectProgress) => void;
	put?: (url: string, body: Uint8Array, o: PutOptions) => Promise<void>;
	putOptions?: PutOptions;
	blockSize?: number;
}): ObjectSink {
	const blockSize = a.blockSize ?? BLOCK_SIZE;
	const put = a.put ?? putObjectWithRetries;
	const known = { ...(a.progress ?? {}) };
	return async (o) => {
		const nonce = o.object.subarray(NONCE_AT, NONCE_AT + NONCE_LEN);
		let rec = known[o.name];
		// Blocks only count for the exact ciphertext they came from.
		if (!rec || !sameBytes(rec.nonce, nonce) || rec.blockSize !== blockSize) {
			rec = { name: o.name, nonce: Array.from(nonce), blockSize, blocksDone: [] };
		}
		known[o.name] = rec;
		a.report({ ...rec }); // the nonce is recorded before any block leaves
		const url = childUrl(a.uploadUrl, o.name);
		if (o.object.length <= blockSize) await put(url, o.object, a.putOptions ?? {});
		else {
			await putObjectInBlocks(url, o.object, {
				...a.putOptions, blockSize, put, done: new Set(rec.blocksDone),
				onBlockDone: (i) => { rec!.blocksDone.push(i); a.report({ ...rec!, blocksDone: [...rec!.blocksDone] }); },
			});
		}
		rec.committed = { bytes: o.object.length, sha256: o.sha256 };
		a.report({ ...rec, blocksDone: [...rec.blocksDone] });
	};
}

/**
 * Where the current run's id lives, so the Output page can find its keys.
 *
 * There were three of these — `spider.outputRunId` (encryptFilesThunk),
 * `spider.directRunId` (LocalFileSelector) and `spider.jobId` (jobsSlice) —
 * written by different submit paths and read by different components. Nothing
 * enforced that a path wrote the pointer its reader looked for, and the
 * blob-mode path wrote none at all: the output key sat in IndexedDB under the
 * job id while the reader looked up a key nobody had stored, and reported the
 * run's decryption key as unrecoverable.
 *
 * This is the one pointer. Every submit path writes it, every reader prefers it,
 * and it is always the job id — the value the IndexedDB records are actually
 * keyed by.
 *
 * The three original constants stay where they are and keep being written, so
 * nothing that reads them breaks; they are simply no longer the only pointer.
 */
export const RUN_ID_STORAGE_KEY = "spider.runId";

/** Record the run id for the current session. Safe to call more than once. */
export function rememberRunId(jobId: string): void {
	if (!jobId) return;
	try {
		sessionStorage.setItem(RUN_ID_STORAGE_KEY, jobId);
	} catch {
		// Private-mode or a storage quota. The Redux `currentJobId` is the
		// primary source anyway; this is the reload fallback, and losing it must
		// never break a submit.
	}
}

/**
 * The current run id, preferring the caller's live value.
 *
 * `currentJobId` from the store is authoritative when present: it survives a
 * reload into a new tab, where sessionStorage would not. The legacy keys are
 * read last so a run submitted by an older build still resolves.
 */
export function resolveRunId(currentJobId?: string | null): string | null {
	if (currentJobId) return currentJobId;
	try {
		return (
			sessionStorage.getItem(RUN_ID_STORAGE_KEY) ||
			sessionStorage.getItem("spider.directRunId") ||
			sessionStorage.getItem("spider.jobId") ||
			sessionStorage.getItem("spider.outputRunId")
		);
	} catch {
		return null;
	}
}

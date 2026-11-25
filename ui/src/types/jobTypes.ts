/** Enclave applications the middleware will dispatch to. */
export const JOB_APPLICATION = {
	DP: "dp",
	SKALD: "skald",
	SKALD_DICOM: "skald_dicom",
	SKALD_IMAGE: "skald_image",
} as const;

export type JobApplication = (typeof JOB_APPLICATION)[keyof typeof JOB_APPLICATION];

/**
 * `upload` streams the dataset through the middleware's spool; `blob` points the
 * enclave at an Azure blob it fetches itself.
 */
export type JobIngestMode = "upload" | "blob";

/**
 * ASSIGNED and EXPIRED are gone. ASSIGNED meant "an enclave is held while we
 * wait for the browser to wrap a key for it" — a wait that can no longer happen,
 * because the key is wrapped for the middleware at submit time. EXPIRED was its
 * timeout.
 */
export type JobState =
	| "CREATED"
	| "UPLOADING"
	| "QUEUED"
	| "KEYED"
	| "DISPATCHING"
	| "RUNNING"
	| "COMPLETED"
	| "FAILED"
	| "CANCELLED";

/** States after which polling stops — nothing further will happen on its own. */
export const TERMINAL_JOB_STATES: readonly JobState[] = [
	"COMPLETED",
	"FAILED",
	"CANCELLED",
];

export function isTerminalJobState(state: string | null | undefined): boolean {
	return !!state && TERMINAL_JOB_STATES.includes(state as JobState);
}

export interface EncryptedUrls {
	blobUrl: string;
	keyVaultUrl: string;
	outputContainerUrl: string;
}

export interface CreateJobRequest {
	application: JobApplication;
	ingest_mode: JobIngestMode;
	config_ciphertext: string;
	/** Blob mode only — upload mode sends these at /upload/init. */
	urls_ciphertext?: EncryptedUrls;
	/** Upload mode only. */
	format?: string;
	filename: string;
	base_iv: string;
	output_base_iv: string;
	/** base64, 256 bytes of RSA-OAEP-SHA256 output, wrapped to the middleware. */
	wrapped_key: string;
	output_wrapped_key: string;
	/** The config turns on free-text NER, so the middleware boots the NER TEE (2026-11-22). */
	needs_ner?: boolean;
}

export interface CreateJobResponse {
	job_id: string;
	state: JobState;
	ingest_mode: JobIngestMode;
	/** False when the job was created without a key and must be keyed later. */
	keyed: boolean;
}

export interface JobStatusResponse {
	job_id: string;
	state: JobState;
	/** Present while QUEUED. 1-based position in the queue. */
	queue_position?: number;
	output_url?: string;
	error?: string;
	application?: JobApplication;
	/** Unix SECONDS, as SQLite stores them — not milliseconds, and not ISO. */
	created_at?: number;
	/** Unix SECONDS. Absent until the job reaches a terminal state. */
	finished_at?: number;
	/**
	 * The enclave's own status payload for this run — the same shape
	 * `GET /enclave/status` used to return, captured by the middleware from the
	 * completion callback and stored against the job.
	 *
	 * This is what makes the job record a complete answer. The singleton status
	 * endpoint answers about whichever enclave replied, goes silent once that
	 * machine is deallocated, and can return another user's run; this field is
	 * scoped to this job and outlives the enclave that produced it.
	 *
	 * Deliberately untyped beyond `status`: the contract is between the enclave
	 * and the result components (outputs.dicom, outputs.image, outputs.direct,
	 * parameter_grid, phase...), and the middleware relays it unchanged.
	 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	result?: Record<string, any>;
}

/**
 * Only needed when a job is created without a key and supplied one later.
 * Accepted at any non-terminal state — there is no deadline, because an unkeyed
 * job is simply never claimed and waits in the queue costing nothing.
 */
export interface SubmitJobKeyRequest {
	wrapped_key: string;
	output_wrapped_key: string;
}

export interface JobEvent {
	state: JobState;
	at: string;
	detail?: string;
}

export interface JobEventsResponse {
	events: JobEvent[];
}

export interface JobListEntry {
	job_id: string;
	application: JobApplication;
	state: JobState;
	output_url?: string;
	/** Unix SECONDS, as SQLite stores them — not milliseconds, and not ISO. */
	created_at?: number;
	/** Unix SECONDS. Absent until the job reaches a terminal state. */
	finished_at?: number;
	filename?: string;
}

export interface ClearJobHistoryResponse {
	/** How many finished jobs were erased. */
	deleted: number;
	/** How many rows survived — jobs still in flight are never deleted. */
	remaining: number;
}

export interface JobListResponse {
	jobs: JobListEntry[];
}

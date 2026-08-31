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
	created_at?: string;
	finished_at?: string;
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
	created_at?: string;
	finished_at?: string;
	filename?: string;
}

export interface JobListResponse {
	jobs: JobListEntry[];
}

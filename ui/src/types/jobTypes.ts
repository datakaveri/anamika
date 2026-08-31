import type { WrappedKeyEntry } from "./fleetTypes";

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

export type JobState =
	| "QUEUED"
	| "KEYED"
	| "ASSIGNED"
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
	/**
	 * Omitted on the cold-start path, where no enclave was attested and there was
	 * nothing to wrap for. Absent means "assign me one and I will key it later";
	 * present-but-unmatched is a 409, which is a different thing entirely.
	 */
	wrapped_keys?: Record<string, WrappedKeyEntry>;
}

export interface CreateJobResponse {
	job_id: string;
	state: JobState;
	ingest_mode: JobIngestMode;
	/** Enclaves the job can be dispatched to. Empty means it can never run. */
	wrapped_for: string[];
}

/**
 * The enclave a job has been assigned to, returned only while ASSIGNED.
 *
 * This is the cold-start handoff: no enclave was attested when the job was
 * created, so the scheduler woke one and is now waiting for the browser to wrap
 * the data key for it. `maa_jwt` must be verified and the public key taken from
 * it — `public_key_pem` is for comparison only, exactly as at /fleet/keys.
 */
export interface JobAssignment {
	tee_id: string;
	public_key_pem: string;
	key_fingerprint: string;
	maa_jwt: string;
	/** Unix seconds. The enclave is released back to the pool after this. */
	key_deadline?: number;
}

export interface JobStatusResponse {
	job_id: string;
	state: JobState;
	/** Present while QUEUED. 1-based position in the queue. */
	queue_position?: number;
	/** Present only while ASSIGNED. */
	assignment?: JobAssignment;
	output_url?: string;
	error?: string;
	application?: JobApplication;
	created_at?: string;
	finished_at?: string;
}

export interface SubmitJobKeyRequest {
	tee_id: string;
	key_fingerprint: string;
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

/** Raised for `409 No usable keys`, which means the fleet rotated mid-submit. */
export class FleetRotatedError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "FleetRotatedError";
	}
}

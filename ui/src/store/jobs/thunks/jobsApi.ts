import axios from "axios";
import { tee_url } from "@/environments/environments";
import { describeApiError } from "@/utils/apiError";
import type {
	CreateJobRequest,
	CreateJobResponse,
	JobStatusResponse,
	JobEventsResponse,
	JobListResponse,
	ClearJobHistoryResponse,
	SubmitJobKeyRequest,
} from "@/types/jobTypes";

const base = () => `${tee_url.url}/jobs`;

/**
 * Middleware and enclave errors both use {title, description}; the description
 * is shown as-is, and a missing or unusable one gets readable wording rather
 * than axios's "Request failed with status code 502" — see utils/apiError.
 */
function describe(error: unknown, fallback: string): string {
	return describeApiError(error, { fallback });
}

/**
 * There is no longer a 409 "No usable keys". It existed because a wrap could be
 * made for an enclave that had since rotated its keypair; nothing the browser
 * wraps for can go stale now, because it wraps for the middleware itself.
 */
export const createJobApi = async (payload: CreateJobRequest): Promise<CreateJobResponse> => {
	try {
		const res = await axios.post<CreateJobResponse>(base(), payload);
		return res.data;
	} catch (error) {
		throw new Error(describe(error, "Failed to create job"));
	}
};

export const getJobApi = async (jobId: string): Promise<JobStatusResponse> => {
	try {
		const res = await axios.get<JobStatusResponse>(`${base()}/${jobId}`);
		return res.data;
	} catch (error) {
		throw new Error(describe(error, "Failed to fetch job status"));
	}
};

export const getJobEventsApi = async (jobId: string): Promise<JobEventsResponse> => {
	try {
		const res = await axios.get<JobEventsResponse>(`${base()}/${jobId}/events`);
		return res.data;
	} catch (error) {
		throw new Error(describe(error, "Failed to fetch job events"));
	}
};

export const listJobsApi = async (limit = 50): Promise<JobListResponse> => {
	try {
		const res = await axios.get<JobListResponse>(base(), { params: { limit } });
		return res.data;
	} catch (error) {
		throw new Error(describe(error, "Failed to fetch job history"));
	}
};

/**
 * Supply a key for a job created without one.
 *
 * Accepted at any non-terminal state; a 409 means the job has already finished
 * or been cancelled. No enclave-specific fields and no deadline — the key is for
 * the middleware, which is fixed for the job's lifetime.
 */
/**
 * Erase the caller's finished job history.
 *
 * Owner-scoped server-side, so this can only ever reach the caller's own rows.
 * In-flight jobs are kept — `remaining` reports how many, so the UI can say so
 * rather than claiming it cleared everything.
 */
export const clearJobHistoryApi = async (): Promise<ClearJobHistoryResponse> => {
	try {
		const res = await axios.delete<ClearJobHistoryResponse>(base());
		return res.data;
	} catch (error) {
		throw new Error(describe(error, "Failed to clear job history"));
	}
};

export const submitJobKeyApi = async (
	jobId: string,
	payload: SubmitJobKeyRequest
): Promise<void> => {
	try {
		await axios.post(`${base()}/${jobId}/key`, payload);
	} catch (error) {
		throw new Error(describe(error, "Failed to hand the key to the assigned enclave"));
	}
};

export const cancelJobApi = async (jobId: string): Promise<void> => {
	try {
		await axios.delete(`${base()}/${jobId}`);
	} catch (error) {
		throw new Error(describe(error, "Failed to cancel job"));
	}
};

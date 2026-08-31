import axios from "axios";
import { tee_url } from "@/environments/environments";
import type {
	CreateJobRequest,
	CreateJobResponse,
	JobStatusResponse,
	JobEventsResponse,
	JobListResponse,
	SubmitJobKeyRequest,
} from "@/types/jobTypes";
import { FleetRotatedError } from "@/types/jobTypes";

const base = () => `${tee_url.url}/jobs`;

/** Middleware and enclave errors both use {title, description}. */
function describe(error: unknown, fallback: string): string {
	if (axios.isAxiosError(error)) {
		const data = error.response?.data as { title?: string; description?: string } | undefined;
		return data?.description || data?.title || error.message || fallback;
	}
	return error instanceof Error ? error.message : fallback;
}

export const createJobApi = async (payload: CreateJobRequest): Promise<CreateJobResponse> => {
	try {
		const res = await axios.post<CreateJobResponse>(base(), payload);

		// A job wrapped for nothing can never be dispatched — it would sit QUEUED
		// forever rather than fail, so treat it as the failure it is.
		if (!res.data?.wrapped_for || res.data.wrapped_for.length === 0) {
			throw new FleetRotatedError(
				"The job was accepted but is not usable by any enclave — the fleet's keys changed while it was being submitted."
			);
		}
		return res.data;
	} catch (error) {
		if (error instanceof FleetRotatedError) throw error;
		// 409 "No usable keys": every key we wrapped for has been rotated out
		// between /fleet/keys and here. Recoverable by re-fetching the fleet.
		if (axios.isAxiosError(error) && error.response?.status === 409) {
			throw new FleetRotatedError(describe(error, "No usable keys"));
		}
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
 * Hand the assigned enclave its wrapped key. Cold-start path only.
 *
 * Accepted only while the job is ASSIGNED. A 409 here means the assignment moved
 * on — usually a requeue onto a different enclave, or the key deadline passing —
 * and the fix is to re-read the job and wrap for whichever enclave it now names.
 */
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

export interface WarmFleetResult {
	warming: string[];
	already_running: string[];
	reserved_until?: number;
}

/**
 * Ask the middleware to bring an enclave up before there is a job for it.
 *
 * Enclaves are deallocated whenever the queue is empty, and a deallocated
 * enclave has no attestation token — so without this the browser has nothing to
 * verify at submit time and falls back to the cold-start path, which needs the
 * tab kept open. Warming during the config step hides the ~2 minute boot behind
 * work the user is already doing, and restores wrap-at-submit.
 *
 * RESOLVES TO NULL RATHER THAN THROWING when the endpoint is missing or fails.
 * This is a pure optimisation layered on a path that works without it: a 404
 * means the middleware simply predates the feature, and treating that as an
 * error would break a flow that is otherwise fine. Never surface this to the
 * user — the cold-start path already reports anything that actually matters.
 */
export const warmFleetApi = async (
	count = 1,
	ttlSeconds?: number
): Promise<WarmFleetResult | null> => {
	try {
		const res = await axios.post<WarmFleetResult>(`${tee_url.url}/fleet/warm`, {
			count,
			...(ttlSeconds ? { ttl_seconds: ttlSeconds } : {}),
		});
		return res.data ?? null;
	} catch {
		return null;
	}
};

export const cancelJobApi = async (jobId: string): Promise<void> => {
	try {
		await axios.delete(`${base()}/${jobId}`);
	} catch (error) {
		throw new Error(describe(error, "Failed to cancel job"));
	}
};

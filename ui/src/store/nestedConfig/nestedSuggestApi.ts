import axios from "axios";
import { nested_suggest, tee_url } from "@/environments/environments";
import {
	describeApiError,
	isServiceUnavailable,
	PRIVACY_ASSISTANT,
	PRIVACY_ASSISTANT_UNAVAILABLE,
} from "@/utils/apiError";
import type {
	NestedInventoryResult,
	NestedJobStatus,
	NestedSuggestError,
	NestedSuggestResult,
} from "@/types/nestedConfigTypes";

/**
 * The route's errors are {title, description}, and the description is written
 * for the end user by whichever hop failed — show it as-is. The other shapes
 * are a middleware that predates the route ({error, message}, or Flask's HTML
 * 404) and no response at all.
 */
interface HttpErrorShape {
	isAxiosError: true;
	code?: string;
	response?: { status?: number; data?: unknown };
}

/** Structural rather than axios.isAxiosError, so it holds wherever axios is mocked. */
const isHttpError = (err: unknown): err is HttpErrorShape =>
	typeof err === "object" && err !== null && (err as HttpErrorShape).isAxiosError === true;

export function toNestedError(err: unknown): NestedSuggestError {
	if (isHttpError(err)) {
		const status = err.response?.status ?? null;
		const body = err.response?.data as Record<string, unknown> | undefined;
		const description =
			(typeof body?.description === "string" && body.description) ||
			(typeof body?.message === "string" && body.message) ||
			"";
		if (description) {
			return { status, title: String(body?.title ?? body?.error ?? "Error"), description };
		}
		if (status === 404) {
			return {
				status,
				title: "Unavailable",
				description: "Nested JSON suggestions are not enabled on the middleware yet.",
			};
		}
		if (err.code === "ECONNABORTED") {
			return {
				status,
				title: "Timed Out",
				description:
					"The suggestion took longer than expected. Try again with a smaller sample.",
			};
		}
		// No answer at all, or a bodyless gateway 5xx: the LLM VM is down.
		if (isServiceUnavailable(err) || (status !== null && status >= 500)) {
			return { status, title: "Unavailable", description: PRIVACY_ASSISTANT_UNAVAILABLE };
		}
		return { status, title: "Error", description: describeApiError(err, { service: PRIVACY_ASSISTANT }) };
	}
	return {
		status: null,
		title: "Error",
		description: describeApiError(err, { fallback: "Something went wrong." }),
	};
}

async function post<T>(file: File, fields: Record<string, string>, timeout: number): Promise<T> {
	const form = new FormData();
	form.append("file", file);
	for (const [k, v] of Object.entries(fields)) form.append(k, v);
	const res = await axios<T>({
		url: `${tee_url.url}/privacy/suggest-config/nested`,
		method: "post",
		headers: { "content-type": "multipart/form-data" },
		data: form,
		timeout,
	});
	return res.data;
}

/** The field inventory alone. Sub-second: the model is not called. */
export const nestedInventoryApi = (file: File, datasetName: string) =>
	post<NestedInventoryResult>(
		file,
		{ dataset_name: datasetName, inventory_only: "1" },
		30_000
	);

/**
 * Start the full suggestion.
 *
 * Sent with `async=1`. An LLM service that batches answers 202 with a job to
 * poll; one that predates batching ignores the flag and answers 200 with the
 * result after a few minutes, so both are handled and the timeout stays long.
 */
export async function startNestedSuggestApi(
	file: File,
	datasetName: string
): Promise<{ kind: "result"; result: NestedSuggestResult } | { kind: "job"; job: NestedJobStatus }> {
	const form = new FormData();
	form.append("file", file);
	form.append("dataset_name", datasetName);
	form.append("input_path", nested_suggest.inputPath);
	form.append("async", "1");
	const res = await axios({
		url: `${tee_url.url}/privacy/suggest-config/nested`,
		method: "post",
		headers: { "content-type": "multipart/form-data" },
		data: form,
		timeout: nested_suggest.timeoutMs,
	});
	if (res.status === 202) return { kind: "job", job: res.data as NestedJobStatus };
	return { kind: "result", result: res.data as NestedSuggestResult };
}

/** One poll of a batched run. */
export async function pollNestedJobApi(jobId: string): Promise<NestedJobStatus> {
	const res = await axios<NestedJobStatus>({
		url: `${tee_url.url}/privacy/suggest-config/nested/jobs/${encodeURIComponent(jobId)}`,
		method: "get",
		timeout: 30_000,
	});
	return res.data;
}

/**
 * User-facing wording for failed network calls.
 *
 * Axios's own messages — "Network Error", "Request failed with status code 502",
 * "timeout of 90000ms exceeded" — were reaching the screen verbatim through
 * `action.error.message` and `e.message` in a dozen places. They tell the user
 * nothing they can act on, and "Network Error" in particular reads as the
 * user's own connection being broken when it is usually one of our services
 * being down (a gateway 502/504 page carries no CORS headers, so the browser
 * reports it as a network failure).
 *
 * `describeApiError` is the one place that wording lives. The response
 * interceptor below applies it to every axios failure, so existing call sites
 * that show `error.message` get a readable sentence without being edited; the
 * original text is kept on `rawMessage` and logged for debugging.
 *
 * Deliberately axios-free (structural checks only), so it can be imported from
 * workers and from tests that mock axios.
 */

export const PRIVACY_ASSISTANT = "Privacy Assistant";

export const PRIVACY_ASSISTANT_UNAVAILABLE =
	"Privacy Assistant is not available currently. Please try again in a few minutes.";

const OFFLINE =
	"You appear to be offline. Check your internet connection and try again.";

/**
 * Body error codes the middleware uses for "the LLM VM did not answer". The
 * accompanying messages vary by route ("Analysis service is unavailable…",
 * "AI assistant is temporarily unavailable.") — the code is what is stable.
 */
const UNAVAILABLE_CODES = new Set(["LLM_UNAVAILABLE", "CHAT_UNAVAILABLE"]);

interface HttpErrorLike {
	isAxiosError: true;
	code?: string;
	message?: string;
	config?: { url?: string; baseURL?: string; method?: string };
	response?: { status?: number; data?: unknown };
}

/** Structural rather than axios.isAxiosError, so it holds wherever axios is mocked. */
export const isHttpError = (err: unknown): err is HttpErrorLike =>
	typeof err === "object" && err !== null && (err as HttpErrorLike).isAxiosError === true;

/**
 * fetch() rejects with a bare TypeError when the request never got a response:
 * "Failed to fetch" (Chromium), "NetworkError when attempting to fetch
 * resource." (Firefox), "Load failed" (Safari).
 */
export const isFetchNetworkError = (err: unknown): boolean =>
	err instanceof TypeError &&
	/failed to fetch|networkerror|load failed|network request failed/i.test(err.message);

/** Which of our services a request was addressed to, for "<service> is not available". */
export function serviceForUrl(url?: string): string {
	if (!url) return "The server";
	if (/\/privacy\/|\/build-hierarch|\/suggest-config/.test(url)) return PRIVACY_ASSISTANT;
	if (/\/jobs(\/|\?|$)/.test(url)) return "The job service";
	if (/\/feedback(\/|\?|$)/.test(url)) return "The report service";
	if (/attest\.azure\.net/.test(url)) return "The attestation service";
	if (/\/(enclave|fleet|attestation)(\/|\?|$)/.test(url)) return "The secure enclave service";
	return "The server";
}

export function unavailableMessage(service: string): string {
	return service === PRIVACY_ASSISTANT
		? PRIVACY_ASSISTANT_UNAVAILABLE
		: `${service} is not available currently. Please try again in a few minutes.`;
}

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/**
 * A human-written message from the response body, if there is one.
 *
 * The middleware uses {error, message}; the job API and the nested-suggest
 * route use {title, description}. Titles ("Error", "Unavailable") are labels,
 * not explanations, so they are not used. A string body is a gateway's HTML
 * error page and is never shown.
 */
function bodyMessage(data: unknown): string | null {
	if (!data || typeof data !== "object") return null;
	const d = data as Record<string, unknown>;
	const text = [d.description, d.message].find(
		(v): v is string => typeof v === "string" && v.trim().length > 0
	);
	if (!text || text.length > 400 || /<[a-z!/][^>]*>/i.test(text)) return null;
	return text.trim();
}

function bodyCode(data: unknown): string | null {
	if (!data || typeof data !== "object") return null;
	const code = (data as Record<string, unknown>).error;
	return typeof code === "string" ? code : null;
}

const requestUrl = (config?: HttpErrorLike["config"]) =>
	config?.url && config.baseURL && !/^https?:/i.test(config.url)
		? `${config.baseURL.replace(/\/$/, "")}/${config.url.replace(/^\//, "")}`
		: config?.url;

export interface DescribeOptions {
	/** Overrides the service inferred from the request URL. */
	service?: string;
	/** Used when nothing more specific can be said. */
	fallback?: string;
}

/** True when the failure means "the service did not answer", not "it said no". */
export function isServiceUnavailable(err: unknown): boolean {
	if (isFetchNetworkError(err)) return true;
	if (!isHttpError(err)) return false;
	if (!err.response) return true;
	const status = err.response.status ?? 0;
	if (UNAVAILABLE_CODES.has(bodyCode(err.response.data) ?? "")) return true;
	return (status === 502 || status === 504) && !bodyMessage(err.response.data);
}

export function describeApiError(err: unknown, opts: DescribeOptions = {}): string {
	const fallback = opts.fallback ?? "The request could not be completed. Please try again.";

	if (isHttpError(err)) {
		const service = opts.service ?? serviceForUrl(requestUrl(err.config));
		const res = err.response;

		if (!res) {
			if (isOffline()) return OFFLINE;
			// A timeout and a refused connection mean the same thing to the user:
			// the service is not answering. The Privacy Assistant's ceilings are set
			// well past a healthy call (see environments.privacy_timeouts), so
			// hitting one is the VM being down, not a slow answer.
			if ((err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") && service !== PRIVACY_ASSISTANT) {
				return `${service} took too long to respond. Please try again in a few minutes.`;
			}
			return unavailableMessage(service);
		}

		const status = res.status ?? 0;
		const body = bodyMessage(res.data);

		if (UNAVAILABLE_CODES.has(bodyCode(res.data) ?? "")) return unavailableMessage(service);
		if (status === 401) return "Your session has expired. Please sign in again.";
		if (body) return body;

		switch (status) {
			case 403:
				return "You do not have permission to do that.";
			case 404:
				return "The requested item was not found. It may have expired or been removed.";
			case 413:
				return "The file is too large for the server to accept.";
			case 429:
				return "Too many requests right now. Please wait a moment and try again.";
			case 502:
			case 503:
			case 504:
				return unavailableMessage(service);
		}
		if (status >= 500) {
			return `${service} ran into a problem. Please try again in a few minutes.`;
		}
		return fallback;
	}

	if (isFetchNetworkError(err)) {
		return isOffline() ? OFFLINE : "Could not reach the server. Please try again in a few minutes.";
	}
	if (err instanceof Error && err.message) return err.message;
	return fallback;
}

let installed = false;

/**
 * Rewrite every axios failure's `message` to the readable sentence.
 *
 * The error stays an AxiosError — `response`, `code` and `config` are
 * untouched, so code that inspects the status or body keeps working — and the
 * original message is preserved on `rawMessage` and logged, since it is no
 * longer on screen for whoever is debugging.
 */
export function installErrorMessageInterceptor(axiosInstance: {
	interceptors: { response: { use: (ok: undefined, fail: (e: unknown) => unknown) => unknown } };
}): void {
	if (installed) return;
	installed = true;
	axiosInstance.interceptors.response.use(undefined, (error: unknown) => {
		if (isHttpError(error) && error instanceof Error) {
			const raw = error.message;
			(error as Error & { rawMessage?: string }).rawMessage = raw;
			error.message = describeApiError(error);
			console.warn(
				`[api] ${(error.config?.method ?? "get").toUpperCase()} ${requestUrl(error.config) ?? "?"} failed:`,
				error.response?.status ?? error.code ?? "no response",
				raw
			);
		}
		return Promise.reject(error);
	});
}

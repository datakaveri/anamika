import { describe, it, expect } from "bun:test";
import {
	describeApiError,
	isServiceUnavailable,
	serviceForUrl,
	PRIVACY_ASSISTANT_UNAVAILABLE,
} from "./apiError";

const MW = "https://middleware.example";

/** The shape axios rejects with, built by hand so axios itself is not needed. */
const httpErr = (
	url: string,
	status?: number,
	data?: unknown,
	code?: string,
	message = status ? `Request failed with status code ${status}` : "Network Error"
) =>
	Object.assign(new Error(message), {
		isAxiosError: true as const,
		code,
		config: { url, method: "post" },
		response: status === undefined ? undefined : { status, data },
	});

describe("describeApiError — Privacy Assistant", () => {
	it("says the assistant is unavailable when the VM never answers (no response)", () => {
		expect(describeApiError(httpErr(`${MW}/privacy/scan`))).toBe(PRIVACY_ASSISTANT_UNAVAILABLE);
	});

	it("treats the client-side ceiling as unavailable, not as a slow answer", () => {
		const e = httpErr(`${MW}/privacy/scan`, undefined, undefined, "ECONNABORTED", "timeout of 90000ms exceeded");
		expect(describeApiError(e)).toBe(PRIVACY_ASSISTANT_UNAVAILABLE);
	});

	it("maps the middleware's LLM_UNAVAILABLE / CHAT_UNAVAILABLE bodies to the standard sentence", () => {
		const scan = httpErr(`${MW}/privacy/scan`, 502, {
			error: "LLM_UNAVAILABLE",
			message: "Analysis service is unavailable. Try again shortly.",
		});
		const chat = httpErr(`${MW}/privacy/chat`, 503, {
			error: "CHAT_UNAVAILABLE",
			message: "AI assistant is temporarily unavailable.",
		});
		expect(describeApiError(scan)).toBe(PRIVACY_ASSISTANT_UNAVAILABLE);
		expect(describeApiError(chat)).toBe(PRIVACY_ASSISTANT_UNAVAILABLE);
	});

	it("maps a bodyless gateway 502/504 (nginx HTML page) to the standard sentence", () => {
		expect(describeApiError(httpErr(`${MW}/privacy/suggest`, 504, "<html>504</html>"))).toBe(
			PRIVACY_ASSISTANT_UNAVAILABLE
		);
		expect(describeApiError(httpErr(`${MW}/build-hierarchy`, 502))).toBe(PRIVACY_ASSISTANT_UNAVAILABLE);
	});

	it("keeps a specific body message that is not about availability", () => {
		const e = httpErr(`${MW}/privacy/chat`, 404, {
			error: "SESSION_NOT_FOUND",
			message: "Session not found or expired.",
		});
		expect(describeApiError(e)).toBe("Session not found or expired.");
	});
});

describe("describeApiError — other services", () => {
	it("never shows axios's own wording", () => {
		for (const e of [
			httpErr(`${MW}/jobs/abc`),
			httpErr(`${MW}/jobs/abc`, 500),
			httpErr(`${MW}/jobs/abc`, 502),
			httpErr(`${MW}/jobs/abc`, 418),
		]) {
			const msg = describeApiError(e);
			expect(msg).not.toMatch(/Network Error|status code|timeout of/i);
		}
	});

	it("names the service that is down", () => {
		expect(describeApiError(httpErr(`${MW}/jobs`))).toBe(
			"The job service is not available currently. Please try again in a few minutes."
		);
	});

	it("prefers the {title, description} body the job API writes for the user", () => {
		const e = httpErr(`${MW}/jobs`, 409, { title: "Conflict", description: "That job was already cancelled." });
		expect(describeApiError(e)).toBe("That job was already cancelled.");
	});

	it("keeps a 503 body that explains itself", () => {
		const e = httpErr(`${MW}/jobs`, 503, { title: "Busy", description: "All enclaves are busy; your job is queued." });
		expect(describeApiError(e)).toBe("All enclaves are busy; your job is queued.");
	});

	it("tells an expired session apart from a failure", () => {
		const e = httpErr(`${MW}/jobs`, 401, { title: "Unauthorized", description: "Missing bearer token" });
		expect(describeApiError(e)).toBe("Your session has expired. Please sign in again.");
	});

	it("does not show an HTML body as a message", () => {
		const e = httpErr(`${MW}/jobs`, 400, { message: "<html><body>Bad</body></html>" });
		expect(describeApiError(e, { fallback: "Could not create the job." })).toBe("Could not create the job.");
	});

	it("translates fetch's TypeError and passes ordinary Errors through", () => {
		expect(describeApiError(new TypeError("Failed to fetch"))).toBe(
			"Could not reach the server. Please try again in a few minutes."
		);
		expect(describeApiError(new Error("The DICOM configuration is not valid."))).toBe(
			"The DICOM configuration is not valid."
		);
		expect(describeApiError("weird", { fallback: "Upload failed" })).toBe("Upload failed");
	});

	it("is idempotent on an error whose message the interceptor already rewrote", () => {
		const e = httpErr(`${MW}/privacy/scan`);
		e.message = describeApiError(e);
		expect(describeApiError(e)).toBe(PRIVACY_ASSISTANT_UNAVAILABLE);
	});
});

describe("serviceForUrl / isServiceUnavailable", () => {
	it("recognises the assistant's routes", () => {
		for (const p of ["/privacy/scan", "/privacy/suggest-config/nested", "/build-hierarchy"]) {
			expect(serviceForUrl(`${MW}${p}`)).toBe("Privacy Assistant");
		}
	});

	it("distinguishes 'did not answer' from 'answered no'", () => {
		expect(isServiceUnavailable(httpErr(`${MW}/privacy/scan`))).toBe(true);
		expect(isServiceUnavailable(httpErr(`${MW}/privacy/scan`, 502, { error: "LLM_UNAVAILABLE" }))).toBe(true);
		expect(isServiceUnavailable(httpErr(`${MW}/privacy/scan`, 400, { message: "Only CSV files are supported." }))).toBe(false);
		expect(isServiceUnavailable(httpErr(`${MW}/privacy/suggest-config/nested`, 504, { description: "Try fewer fields." }))).toBe(false);
	});
});

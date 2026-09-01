import axios from "axios";
import { issue_report } from "@/environments/environments";
import type { ReportContext } from "./reportContext";

export interface IssueReportPayload {
	to: string;
	subject: string;
	category: string;
	description: string;
	report: string;
	context: ReportContext;
}

/**
 * Flat rather than a discriminated union: this project compiles with
 * `strict: false`, which turns off the literal-type narrowing a
 * `{ok:true} | {ok:false, …}` union depends on, so callers would have to cast to
 * read `reason` at all. Optional fields say the same thing and stay readable.
 */
export interface SendOutcome {
	ok: boolean;
	/** Why it failed. Absent when ok. */
	reason?: string;
	/** The route is not deployed — the mail fallback is the right response. */
	endpointMissing?: boolean;
}

/**
 * POST the report so the user never leaves the page.
 *
 * Returns a result rather than throwing, because the caller's next move depends
 * on WHY it failed: a missing route means the endpoint is not deployed yet and
 * the mail client is the right fallback, whereas a 500 means it is deployed and
 * broken, and silently opening a mail client there would hide a real outage
 * from the person best placed to report it.
 *
 * `endpointMissing` covers 404/405 (no such route, or wrong method) and network
 * failures — the shapes "this does not exist" actually takes from a browser.
 * A CORS rejection is indistinguishable from a network error here, and lands in
 * the same bucket on purpose: both mean the request never got an answer.
 */
export async function sendIssueReport(payload: IssueReportPayload): Promise<SendOutcome> {
	try {
		// The auth interceptor attaches the bearer token for any tee_url request,
		// so nothing to add here — and deliberately does NOT attach it when
		// VITE_ISSUE_REPORT_URL points somewhere off our own infrastructure.
		await axios.post(issue_report.endpoint, payload, { timeout: 15_000 });
		return { ok: true };
	} catch (error) {
		if (axios.isAxiosError(error)) {
			const status = error.response?.status;
			if (status === undefined) {
				return {
					ok: false,
					endpointMissing: true,
					reason: "The report service could not be reached.",
				};
			}
			if (status === 404 || status === 405) {
				return {
					ok: false,
					endpointMissing: true,
					reason: "The report service is not available on this deployment yet.",
				};
			}
			const data = error.response?.data as { title?: string; description?: string } | undefined;
			return {
				ok: false,
				endpointMissing: false,
				reason: data?.description || data?.title || `The report service returned ${status}.`,
			};
		}
		return {
			ok: false,
			endpointMissing: true,
			reason: error instanceof Error ? error.message : "The report could not be sent.",
		};
	}
}

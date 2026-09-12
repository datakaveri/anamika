import type { RootState } from "@/store/store";
import { decodeJwtPayload } from "@/utils/authStorage";

/**
 * The diagnostic half of an issue report.
 *
 * Collected from the store rather than asked for, because the questions worth
 * asking ("what state was the job in?", "which enclave application?") are ones
 * the user has no way to answer and we already know. A report that says only
 * "it didn't work" costs a round trip to become actionable.
 *
 * Deliberately NOT collected: the dataset, any column names, any preview rows,
 * any URL that could carry a SAS token, and the access token itself. A bug
 * report is not a channel for the data this product exists to protect — and it
 * leaves the browser through the user's own mail client, i.e. somewhere with no
 * confidentiality guarantees at all.
 */
export interface ReportContext {
	reportedAt: string;
	page: string;
	step: number | null;
	flow: string;
	datasetFormat: string;
	jobId: string | null;
	jobState: string | null;
	queuePosition: number | null;
	jobError: string | null;
	uploadStatus: string | null;
	outputStatus: string | null;
	outputError: string | null;
	attestation: string | null;
	user: string | null;
	userAgent: string;
	viewport: string;
}

/** Wizard step → the name the user would recognise it by. */
const STEP_NAMES: Record<number, string> = {
	1: "Home",
	2: "Choose flow",
	3: "Privacy parameters",
	4: "Query parameters",
	5: "Data",
	6: "Data URLs",
	7: "Configuration",
	8: "Encryption",
	9: "Attestation",
	10: "Output",
	11: "Settings",
	12: "Run history",
	13: "Output (from history)",
};

const describeFlow = (state: RootState): string => {
	const format = state.localDataset?.metadata?.format;
	if (format === "dicom") return "DICOM de-identification";
	if (format === "image") return "Image de-identification";
	// The form itself is not in Redux, so the DP flow is inferred the same way
	// the output page infers it — from what the run produced.
	const output = state.output?.output as { results?: unknown; result?: unknown } | null;
	if (output?.results || output?.result) return "Differential Privacy";
	return "K-Anonymization";
};

export function collectReportContext(state: RootState): ReportContext {
	const token = state.auth?.accessToken ?? null;
	const payload = token ? decodeJwtPayload(token) : null;
	const step = state.counter?.value ?? null;

	return {
		reportedAt: new Date().toISOString(),
		page: `${window.location.origin}${window.location.pathname}`,
		step,
		flow: describeFlow(state),
		datasetFormat: state.localDataset?.metadata?.format ?? "—",
		jobId: state.jobs?.currentJobId ?? sessionStorage.getItem("spider.jobId") ?? null,
		jobState: state.jobs?.state ?? null,
		queuePosition: state.jobs?.queuePosition ?? null,
		jobError: state.jobs?.error ?? null,
		uploadStatus: state.directUpload?.enabled ? state.directUpload.status : null,
		outputStatus: state.output?.output?.status ?? state.output?.loading ?? null,
		outputError: state.output?.error ?? null,
		attestation: state.fleet?.status ?? null,
		// An identifier, not the token: enough to find the session server-side,
		// useless to anyone who intercepts the mail.
		user: (payload?.email as string) || (payload?.sub as string) || null,
		userAgent: navigator.userAgent,
		viewport: `${window.innerWidth}x${window.innerHeight}`,
	};
}

const row = (label: string, value: unknown): string | null =>
	value === null || value === undefined || value === "" ? null : `${label}: ${value}`;

/** The whole report as plain text — what gets copied, and what gets mailed. */
export function formatReport(
	description: string,
	category: string,
	context: ReportContext
): string {
	const stepName = context.step != null ? STEP_NAMES[context.step] : undefined;

	const lines = [
		"ANAMIKA issue report",
		"====================",
		"",
		`Category: ${category}`,
		"",
		"What happened",
		"-------------",
		description.trim() || "(not described)",
		"",
		"Context",
		"-------",
		row("Reported at", context.reportedAt),
		row("Page", context.page),
		row("Step", stepName ? `${context.step} (${stepName})` : context.step),
		row("Flow", context.flow),
		row("Input format", context.datasetFormat),
		row("User", context.user),
		"",
		"Job",
		"---",
		row("Job id", context.jobId) ?? "Job id: (no job was created)",
		row("Job state", context.jobState),
		row("Queue position", context.queuePosition),
		row("Job error", context.jobError),
		row("Upload status", context.uploadStatus),
		row("Attestation", context.attestation),
		row("Output status", context.outputStatus),
		row("Output error", context.outputError),
		"",
		"Browser",
		"-------",
		row("User agent", context.userAgent),
		row("Viewport", context.viewport),
	];

	return lines.filter((line) => line !== null).join("\n");
}

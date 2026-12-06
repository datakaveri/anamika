import type { JobState } from "../ao/aoClient";

/**
 * The Output step's timeline for an AO job, in the style of the middleware page's JobProgress.
 *
 * The AO's API has no events endpoint, so times come from what this browser saw: the run step marks
 * CREATED, KEY_STORED and PLANNING while it submits, and the Output step records `updated_at` the first
 * time each later state is polled. A state passed without a time (e.g. the page was opened later) is
 * shown done with "—".
 */
export const AO_STEP_ORDER: JobState[] = ["CREATED", "KEY_STORED", "PLANNING", "RUNNING", "AWAITING_APPROVAL", "SUCCEEDED"];

export const AO_STEP_LABELS: Record<string, string> = {
	CREATED: "Job created",
	KEY_STORED: "Key sealed in the key store",
	PLANNING: "Encrypted data uploaded",
	RUNNING: "Running in a confidential VM",
	AWAITING_APPROVAL: "Waiting for your choice of k",
	SUCCEEDED: "Completed",
	FAILED: "Failed",
	CANCELLED: "Cancelled",
};

/** The boxes to show: the approval box only for a job that stopped there (explore k first). */
export function aoSteps(seen: Record<string, string>, state: JobState | null): JobState[] {
	const approval = state === "AWAITING_APPROVAL" || Boolean(seen.AWAITING_APPROVAL);
	return AO_STEP_ORDER.filter((s) => s !== "AWAITING_APPROVAL" || approval);
}

/** Record the time a state was first seen. Returns the same object when nothing changed. */
export function noteState(seen: Record<string, string>, state: JobState, at: string | undefined): Record<string, string> {
	if (seen[state]) return seen;
	return { ...seen, [state]: at || new Date().toISOString() };
}

/**
 * Events for JobProgress: every box up to the current state is reached (with its time, or "" when
 * unknown). A failed or cancelled job reaches only the boxes it was seen in, then its final state.
 */
export function aoTimelineEvents(state: JobState | null, seen: Record<string, string>): { state: string; at: string }[] {
	if (!state) return [];
	const steps = aoSteps(seen, state);
	if (state === "FAILED" || state === "CANCELLED") {
		return [...steps.filter((s) => seen[s]).map((s) => ({ state: s, at: seen[s] })), { state, at: seen[state] ?? "" }];
	}
	const upto = steps.indexOf(state);
	return steps.slice(0, upto + 1).map((s) => ({ state: s, at: seen[s] ?? "" }));
}

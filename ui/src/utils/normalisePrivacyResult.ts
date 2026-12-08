import type { Phase1Result, Phase2Result } from "@/types/privacyAssistantTypes";

/**
 * Fill in the buckets the privacy service leaves out.
 *
 * `SuggestConfigResponse.to_dict` (`models/types.py:113`, P3DX-LLM-Service) **omits
 * every empty bucket**. A Phase 2 response is therefore not the full shape — it
 * carries only the techniques that matched. The grievance CSV's real response
 * (captured live and committed as `test_datasets/phase2_haryana_grievance.json`)
 * has exactly eight top-level keys:
 *
 *     conflict_warnings, free_text_anonymization, hashing_with_salt,
 *     key_identifier_techniques, not_anonymized, notes, phase, suppress
 *
 * and no `encrypt`, `masking`, `tokenization`, `charcloak`, `quasi_identifiers`
 * or `sensitive` at all.
 *
 * THIS WAS THE BUG behind "the service classifies Complaint correctly and
 * nothing appears in the UI". Every reader treated those keys as required —
 * `phase2Result.encrypt.flatMap(...)` in Phase2View, `phase2.masking.forEach(...)`
 * in handleApplyPhase2 — so the first missing bucket threw a TypeError during
 * render and took the whole Phase 2 review screen with it. Nothing was "silently
 * dropped": the screen never drew. Adding `free_text_anonymization` to those
 * readers could not help while the line above it crashed first.
 *
 * Normalising once, where the response enters the app, rather than guarding at
 * each of the ~25 read sites: a guard that has to be remembered at every new
 * call site is the same bug waiting for the next bucket the service adds. The
 * service is free to keep omitting empty keys — that is a reasonable thing for
 * it to do, and this makes it a non-event.
 */

const asStringArray = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

const asArray = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

const asRecord = <T,>(value: unknown): Record<string, T> =>
	value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, T>)
		: {};

export const normalisePhase2Result = (
	raw: Partial<Phase2Result> | null | undefined,
	sessionId?: string
): Phase2Result => {
	const quasi = asRecord<unknown>(raw?.quasi_identifiers);
	return {
		session_id: raw?.session_id ?? sessionId ?? "",
		// The service sends `phase: "technique_suggestion"` here, not the number
		// our type names. Nothing reads it, so it is pinned rather than widened.
		phase: 2,
		suppress: asStringArray(raw?.suppress),
		hashing_with_salt: asStringArray(raw?.hashing_with_salt),
		encrypt: asArray<Phase2Result["encrypt"][number]>(raw?.encrypt),
		masking: asArray<Phase2Result["masking"][number]>(raw?.masking),
		tokenization: asArray<Phase2Result["tokenization"][number]>(raw?.tokenization),
		charcloak: asStringArray(raw?.charcloak),
		free_text_anonymization: asStringArray(raw?.free_text_anonymization),
		key_identifier_techniques: asRecord<Array<{ technique: string; reason?: string }>>(
			raw?.key_identifier_techniques
		),
		quasi_identifiers: {
			categorical: asArray<{ column: string }>(quasi.categorical),
			numerical: asArray<{ column: string; type: string }>(quasi.numerical),
		},
		sensitive: asStringArray(raw?.sensitive),
		conflict_warnings: asStringArray(raw?.conflict_warnings),
		derivative_columns: asRecord<Phase2Result["derivative_columns"][string]>(
			raw?.derivative_columns
		),
		review_needed: asStringArray(raw?.review_needed),
		notes: asStringArray(raw?.notes),
		...(raw?.categorical_hierarchies
			? { categorical_hierarchies: raw.categorical_hierarchies }
			: {}),
	};
};

/**
 * The same treatment for Phase 1.
 *
 * `KeyIdentifierScanResponse.to_dict` (`models/types.py:71`) always sends
 * `individual_candidates`, `composite_candidates` and `notes`, but omits
 * `sensitive_parameters` and `context_insights` when empty — and Phase1View
 * reads `.length` on both unguarded, so a dataset with neither crashed the
 * review screen exactly as the Phase 2 buckets did.
 *
 * Scope: this fills absent buckets and nothing else. The service also sends `k`
 * and `suppression_limit` top-level with no `dataset_context` key, which the UI
 * reads from `dataset_context` and therefore never finds — a real bug, but a
 * separate one that costs a silent no-op rather than a crash, and deliberately
 * left alone here. See the worklog entry of 2026-09-17.
 */
export const normalisePhase1Result = (
	raw: Partial<Phase1Result> | null | undefined,
	sessionId?: string
): Phase1Result => {
	return {
		session_id: raw?.session_id ?? sessionId ?? "",
		phase: 1,
		individual_candidates: asArray<Phase1Result["individual_candidates"][number]>(
			raw?.individual_candidates
		),
		composite_candidates: asArray<Phase1Result["composite_candidates"][number]>(
			raw?.composite_candidates
		),
		sensitive_parameters: asArray<Phase1Result["sensitive_parameters"][number]>(
			raw?.sensitive_parameters
		),
		context_insights: asArray<Phase1Result["context_insights"][number]>(raw?.context_insights),
		notes: asStringArray(raw?.notes),
		// Passed through untouched: absent on every real scan, and correcting that
		// is the deferred k / suppression_limit fix, not this one.
		...(raw?.dataset_context ? { dataset_context: raw.dataset_context } : {}),
	};
};

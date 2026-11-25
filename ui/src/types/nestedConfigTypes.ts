/**
 * POST /privacy/suggest-config/nested — the middleware's passthrough to the LLM
 * service's /suggest-config/nested.
 *
 * Fields are JSON paths, not columns: `[].citizen_details.name`, where `[]`
 * means "every item of this list". The same key can be decided differently in
 * different places, which is the whole reason this is not the CSV flow.
 */

export type NestedAction =
	| "keep"
	| "suppress"
	| "hashing_with_salt"
	| "qi_constraints"
	| "size"
	| "masking"
	| "charcloak"
	| "tokenization"
	| "encrypt"
	| "free_text";

export interface NestedReviewRow {
	path: string;
	action: NestedAction | string;
	/** The rule that decided this path; "<default>" means none did, so it is removed. */
	matched_by: string;
	reason?: string;
	/** Only for actions with settings: date precision, band width, mask positions… */
	params?: Record<string, unknown>;
	/** Present only when the model meant something other than what the config does. */
	model_intended?: string;
}

export interface NestedInventoryRow {
	path: string;
	occurrences?: number;
	non_empty?: number;
	types?: string[];
	distinct_count?: number;
	distinct_capped?: boolean;
	max_length?: number;
	example_values?: unknown[];
	[key: string]: unknown;
}

/**
 * The SKALD config, shaped like every other: `data_type` names the section.
 * The section is opaque here on purpose — it is submitted exactly as the
 * service sanitised it, and there is no endpoint to re-check an edited one.
 */
export interface NestedSkaldConfig {
	data_type: string;
	[section: string]: unknown;
}

export interface NestedSuggestResult {
	config: NestedSkaldConfig;
	review: NestedReviewRow[];
	flags: string[];
	warnings: string[];
	inventory: NestedInventoryRow[];
	batches?: number;
}

export interface NestedInventoryResult {
	inventory: NestedInventoryRow[];
	/** Sent by a batching LLM service; absent from one that predates it. */
	max_paths_per_batch?: number;
	max_total_paths?: number;
	batches?: number;
}

/** GET /privacy/suggest-config/nested/jobs/<id> — a batched run in progress. */
export interface NestedJobStatus {
	job_id: string;
	status: "queued" | "running" | "succeeded" | "failed";
	batches?: number;
	batches_done?: number;
	result?: NestedSuggestResult;
	error?: { title?: string; description?: string };
}

/** Every error from this route, middleware or LLM, is {title, description}. */
export interface NestedSuggestError {
	status: number | null;
	title: string;
	description: string;
}

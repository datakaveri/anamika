export type AssistantPhase =
	| "idle"
	| "scanning"
	| "phase1_review"
	| "suggesting"
	| "phase2_review"
	| "done";

/**
 * A Phase 1 candidate.
 *
 * Only `column` and `reason` are guaranteed. The rule engine emits a different
 * subset from the LLM — a `source: "rule_engine"` candidate carries
 * `suggested_techniques` and no `action`/`confidence`/`category` at all — so
 * every field but those two is optional and every reader has to cope with it
 * missing rather than calling `.replace` on undefined.
 */
export interface IndividualCandidate {
	column: string;
	reason: string;
	action?: string;
	confidence?: "high" | "medium" | "low";
	category?: string;
	/** "rule_engine" | "llm" — which half of the service classified the column. */
	source?: string;
	/**
	 * Human-readable technique recommendations, e.g.
	 * `["free_text_anonymization (NER-based in-text redaction)"]`. Prose, not a
	 * vocabulary: the action name is the leading token, the parenthetical is an
	 * explanation, and neither is safe to parse into a field name.
	 */
	suggested_techniques?: string[];
}

export interface CompositeCandidate {
	columns: string[];
	risk: string;
	suggestion: string;
}

export interface SensitiveParameter {
	column: string;
	reason: string;
	action: string;
}

export interface ContextInsight {
	derived_column: string;
	source_column: string;
	relationship: string;
	explanation: string;
}

export interface DatasetContext {
	domain?: string;
	overall_risk?: string;
	k?: number;
	suppression_limit?: number;
	[key: string]: unknown;
}

export interface Phase1Result {
	session_id: string;
	phase: 1;
	individual_candidates: IndividualCandidate[];
	composite_candidates: CompositeCandidate[];
	sensitive_parameters: SensitiveParameter[];
	context_insights: ContextInsight[];
	notes: string[];
	dataset_context?: DatasetContext;
}

export interface QuasiIdentifiers {
	categorical: Array<{ column: string }>;
	numerical: Array<{ column: string; type: string }>;
}

// lattice: rawValue → [level1, level2, ...]. A "*" key = catch-all (partial coverage).
// Example: { "A+": ["A", "*"], "A-": ["A", "*"], "*": ["Other", "*"] }
export type HierarchyLattice = Record<string, string[]>;

export interface CategoricalHierarchy {
	column: string;
	coverage: "complete" | "partial";
	lattice: HierarchyLattice;
}

export interface DerivativeColumnInfo {
	derived_from: string;
	relationship: string;
	note: string;
}

export interface Phase2Result {
	session_id: string;
	phase: 2;
	suppress: string[];
	hashing_with_salt: string[];
	encrypt: Array<Record<string, { format_preserving?: boolean }>>;
	masking: Array<{
		column: string;
		masking_char?: string;
		characters_to_mask?: number[];
		regex_patterns?: Array<{
			type: "before" | "after" | "in_between";
			delimiter?: string;
			start?: string;
			end?: string;
			masking_char?: string;
			length?: number;
		}>;
	}>;
	tokenization: Array<{ column: string; prefix: string; digits: number }>;
	charcloak: string[];
	/**
	 * Columns whose PII is redacted inside the prose, the narrative left intact.
	 *
	 * A whole-column label like `suppress`: no parameters, nothing to configure.
	 * It went into the service in ee3a149 (2026-09-03) without a contract update,
	 * so it is optional here — a result from before that build has no such key,
	 * and reading it as `[]` is right for those.
	 */
	free_text_anonymization?: string[];
	/**
	 * Per-column techniques for the confirmed identifiers, carrying the service's
	 * reason for each. Duplicates the top-level buckets for the columns both
	 * name; the buckets win, and this is read for the ones they miss.
	 */
	key_identifier_techniques?: Record<string, Array<{ technique: string; reason?: string }>>;
	quasi_identifiers: QuasiIdentifiers;
	sensitive: string[];
	conflict_warnings: string[];
	derivative_columns: Record<string, DerivativeColumnInfo>;
	review_needed: string[];
	notes: string[];
	// Payload format: column → lattice (as returned by /suggest and submitted to pipeline)
	categorical_hierarchies?: Record<string, HierarchyLattice>;
}

export interface ChatMessage {
	role: "user" | "assistant";
	content: string;
}

/**
 * Technique parameters a chat update can carry.
 *
 * Without these, "mask only the day of DateOfBirth" can only ever move the
 * column into `masking` — it cannot say WHICH characters, so the pipeline masks
 * nothing and the column passes through in the clear. The technique looks
 * configured and does nothing, which is the worst of the three outcomes.
 *
 * Every field is optional and forward-compatible: the privacy service does not
 * send them yet (see docs/privacy-assistant-chat-contract.md), and the UI
 * derives a sensible default when they are absent rather than emitting a no-op.
 */
export interface ChatUpdateParams {
	/** masking — the character to substitute. Defaults to "*". */
	masking_char?: string;
	/** masking — 1-based character positions to replace. */
	characters_to_mask?: number[];
	/** encrypt — keep the value's shape, so a typed field stays valid. */
	format_preserving?: boolean;
	/** tokenization */
	prefix?: string;
	digits?: number;
}

export interface ChatUpdate {
	column: string;
	new_action: string;
	reason: string;
	/** Optional per-technique parameters. See ChatUpdateParams. */
	params?: ChatUpdateParams;
}

export interface ChatResponse {
	response: string;
	followups: string[];
	updates: ChatUpdate[] | null;
}

export interface Override {
	column: string;
	original_action: string;
	new_action: string;
	reason: string;
}

export interface SampleDataset {
	id: string;
	name: string;
	description: string;
	scenario: string;
	domain: string;
	url: string;
}

export const SAMPLE_DATASETS: SampleDataset[] = [
	{
		id: "healthcare_standard",
		name: "Healthcare — Standard",
		description: "Patient records with correctly named columns",
		scenario: "Baseline: correct names, correct data",
		domain: "Healthcare",
		url: "",
	},
	{
		id: "healthcare_mismatch",
		name: "Healthcare — Column Name Mismatch",
		description: "Columns named SSN / ZIP but containing Aadhaar / Indian pincodes",
		scenario: "Tests: LLM detects value-vs-name mismatch",
		domain: "Healthcare",
		url: "",
	},
	{
		id: "telangana_ration",
		name: "Telangana — Ration Card Data",
		description: "Telangana synthetic ration card records with Aadhaar UIDs, caste, and location data",
		scenario: "Tests: Aadhaar detection, caste as sensitive attribute, DPDPA 2023 compliance, address QI",
		domain: "Telangana",
		url: "https://anondata2.blob.core.windows.net/encrypted-data/telangana_ration.csv.enc",
	},
	{
		id: "banking",
		name: "Banking — Transactions",
		description: "Account and transaction data with IFSC codes",
		scenario: "Tests: financial domain detection, charcloak technique",
		domain: "Banking",
		url: "",
	},
	{
		id: "research_derivatives",
		name: "Research — Derivative Columns",
		description: "Dataset where Age + DateOfBirth and Email + EmailDomain both coexist",
		scenario: "Tests: LLM detects derivable/redundant column relationships",
		domain: "Research",
		url: "",
	},
	{
		id: "ecommerce",
		name: "Ecommerce — Orders",
		description: "Customer order data with shipping addresses and contact details",
		scenario: "Tests: non-healthcare domain, address tokenisation, QI detection",
		domain: "Ecommerce",
		url: "",
	},
];

export const TECHNIQUE_LABELS: Record<string, string> = {
	suppress: "Removed from dataset",
	hashing_with_salt: "Pseudonymised (hashed)",
	encrypt: "Encrypted (format-preserving)",
	encrypt_standard: "Encrypted (standard)",
	masking: "Masked (partial hide)",
	tokenization: "Tokenised (replace with token)",
	charcloak: "Character masking",
	free_text_anonymization: "Redacted in place (free text)",
	quasi_categorical: "Generalised (categorical)",
	quasi_numerical: "Generalised (numerical range)",
	sensitive: "⚠ Sensitive — exclude from sharing",
	data_minimisation: "⛔ Data minimisation required",
};

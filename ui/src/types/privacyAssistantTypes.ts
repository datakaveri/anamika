export type AssistantPhase =
	| "idle"
	| "scanning"
	| "phase1_review"
	| "suggesting"
	| "phase2_review"
	| "done";

export interface IndividualCandidate {
	column: string;
	action: string;
	reason: string;
	confidence: "high" | "medium" | "low";
	category: string;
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

export interface Phase1Result {
	session_id: string;
	phase: 1;
	individual_candidates: IndividualCandidate[];
	composite_candidates: CompositeCandidate[];
	sensitive_parameters: SensitiveParameter[];
	context_insights: ContextInsight[];
	notes: string[];
}

export interface QuasiIdentifiers {
	categorical: Array<{ column: string }>;
	numerical: Array<{ column: string; type: string }>;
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
	quasi_identifiers: QuasiIdentifiers;
	sensitive: string[];
	conflict_warnings: string[];
	derivative_columns: Record<string, DerivativeColumnInfo>;
	review_needed: string[];
	notes: string[];
}

export interface ChatMessage {
	role: "user" | "assistant";
	content: string;
}

export interface ChatUpdate {
	column: string;
	new_action: string;
	reason: string;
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
		id: "hr_employee",
		name: "HR — Employee Records",
		description: "Payroll and employment data with PAN, bank account, salary",
		scenario: "Tests: financial codes, salary routing, sensitive attributes",
		domain: "HR",
		url: "",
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
	suppress: "Remove from dataset",
	hashing_with_salt: "Pseudonymise (hash)",
	encrypt: "Encrypt (format-preserving)",
	encrypt_standard: "Encrypt (standard)",
	masking: "Mask (partial hide)",
	tokenization: "Tokenise (replace with token)",
	charcloak: "Character masking",
	quasi_categorical: "Generalise (categorical)",
	quasi_numerical: "Generalise (numerical range)",
	sensitive: "⚠ Sensitive — exclude from sharing",
	data_minimisation: "⛔ Data minimisation required",
};

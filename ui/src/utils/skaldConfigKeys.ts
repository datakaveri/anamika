/**
 * Keep the SKALD config to keys SKALD reads (2026-11-25).
 *
 * Why: since 4.0, SKALD refuses any data_type-section key it does not read
 * (CONFIG_UNKNOWN_KEY), so a misspelt protection can't be silently ignored.
 * The UI kept a few of its own state fields in that section, and five jobs on
 * 2026-11-25 failed with `Unknown config key: generalize`. The two built-in
 * samples (healthcare_standard, banking_transactions) and the Privacy
 * Assistant's overrides mirror `quasi_identifiers` into `generalize`, which
 * only the UI reads.
 *
 * What:
 *  - stripUiOnlySkaldKeys removes fields that are UI state and whose content
 *    already lives in a key SKALD reads (generalize → quasi_identifiers;
 *    numerical → quasi_identifiers; *_params → encrypt / masking), plus the
 *    legacy ARX panel's fields when ARX is not the chosen technique.
 *  - unknownSkaldKeys lists anything else SKALD would refuse, so the Summary
 *    step can block the run BEFORE the upload with a readable message, rather
 *    than the enclave failing after it. A genuine mistake is still caught, never
 *    dropped: dropping an unknown key is exactly the silent failure SKALD's check
 *    exists to prevent.
 */

/**
 * SKALD 4.1.0's KNOWN_SECTION_KEYS (k-anonymisation SKALD/src/pipeline/bootstrap.rs).
 * Update together with SKALD. Keys starting with "_" are comments and always allowed.
 */
export const SKALD_SECTION_KEYS: ReadonlySet<string> = new Set([
	// output, run control
	"output_path", "output_directory", "key_directory", "pass", "clean_output", "compute_parameter_grid",
	"flow_mode", "generalization_node",
	// k-anonymity
	"k_anonymize", "suppression_limit", "quasi_identifiers", "categorical_hierarchies", "size",
	"qi_constraints", "fixed_bins", "l_diversity",
	// column techniques
	"suppress", "hashing_with_salt", "hashing_without_salt", "shared_hash_salts", "masking", "encrypt",
	"charcloak", "tokenization",
	// inputs and sinks
	"sheet_joins", "restore_sheets", "free_text_anonymization", "input", "output_sink",
	// nested JSON / FHIR flows
	"nested_json", "fhir_bundle", "input_path", "dry_run", "default_action", "keep", "free_text", "filename",
	"code_rules", "drop_resources", "output_names", "propagation", "hash_strip_prefixes",
	// annotation only
	"insensitive_columns",
	// legacy, accepted only when empty
	"fpe",
]);

/** UI state whose content SKALD already receives under another key. */
const UI_MIRROR_KEYS = ["generalize", "numerical", "encrypt_params", "masking_params"];

/** The legacy ARX panel's fields (operation "k_anonymize"); never SKALD settings. */
const ARX_ONLY_KEYS = ["allow_record_suppression", "levels", "width", "sensitive_column"];

/**
 * Remove UI-only fields from a SKALD data_type section, in place. Returns the
 * keys removed. `arxSelected` keeps the ARX fields for the ARX technique.
 */
export function stripUiOnlySkaldKeys(section: Record<string, unknown> | undefined, arxSelected = false): string[] {
	if (!section || typeof section !== "object") return [];
	const removed: string[] = [];
	for (const key of [...UI_MIRROR_KEYS, ...(arxSelected ? [] : ARX_ONLY_KEYS)]) {
		if (key in section) {
			delete section[key];
			removed.push(key);
		}
	}
	return removed;
}

/** Keys of a data_type section SKALD would refuse (comments, "_…", are fine). */
export function unknownSkaldKeys(section: unknown): string[] {
	if (!section || typeof section !== "object" || Array.isArray(section)) return [];
	return Object.keys(section).filter((k) => !k.startsWith("_") && !SKALD_SECTION_KEYS.has(k));
}

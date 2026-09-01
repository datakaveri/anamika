/**
 * One description per anonymisation technique, shared by every surface that
 * explains a technique to the user.
 *
 * Previously each technique panel carried its own inline `tooltipText`, and the
 * Privacy Assistant carried none at all — so a suggestion said "Pseudonymise
 * (hash)" with no way to find out what that does to the data, while the config
 * step three clicks later explained it fully. Same technique, two different
 * amounts of help, depending on where you happened to be standing.
 *
 * Keys are the enclave-contract technique identifiers (the values used in
 * `operations` and in the Privacy Assistant's `new_action`), NOT display
 * strings. `quasi_categorical` / `quasi_numerical` are assistant-only spellings
 * of the same SKALD generalisation step, so they share its text.
 */
export const TECHNIQUE_INFO: Record<string, string> = {
	suppress:
		"The removal of an entire part of data (also referred to as “column” in databases and spreadsheets) in a dataset. This is the strongest type of anonymisation technique, because there is no way of recovering any information from such an attribute or this attribute maybe very sensitive.",

	hashing_with_salt:
		"Hashing is a one-way transformation of data values. Selected columns will be hashed using a cryptographic hash function.",

	encrypt:
		"Encryption is the process of encoding data to prevent unauthorized access. Selected columns will be encrypted using a secure encryption algorithm.",

	masking:
		"Masking replaces sensitive data characters with symbols while preserving the format. Selected columns will have their characters replaced based on the masking parameters you configure.",

	tokenization:
		"Tokenization replaces sensitive data values with unique tokens. Selected columns will be tokenized with prefix “TK-” and 8 digits.",

	charcloak:
		"Charcloak replaces sensitive data with character-level obfuscation. Selected columns will be processed using the charcloak algorithm.",

	free_text_anonymization:
		"Scans the selected columns for identifying information embedded within free-flowing text and redacts it, while leaving the surrounding text intact.",

	quasi_identifiers:
		"Quasi-identifiers are pieces of information that are not of themselves unique identifiers, but are sufficiently well correlated with an entity that they can be combined with other quasi-identifiers to create a unique identifier. So we generalize them as part of K-anonymization.",

	sensitive:
		"A sensitive attribute is the value an attacker would learn if they re-identified a record — a diagnosis, a caste, an income band. It is not generalised itself; it is the thing K-anonymisation and l-diversity protect, and it is usually the reason the dataset is sensitive at all.",

	// DICOM-only. No tabular equivalent: these act on the structure of a DICOM
	// value (a date, a UID) rather than on a column of independent records.
	generalize:
		"Coarsens the value in place rather than removing it — a birth date becomes a year, an age becomes a band. The attribute stays usable for grouping while stopping short of identifying anyone.",

	date_shift:
		"Moves every selected date by one constant offset. The intervals between studies survive, so a follow-up two weeks after a scan is still two weeks after it, but the absolute dates no longer pin the patient to a real point in time.",

	uid_remap:
		"Replaces the UID with a freshly generated one, applied consistently across the file so every internal reference still resolves. Without this the file can be matched back to the original study by anyone holding it, however thoroughly the other tags were cleaned.",
};

// The assistant names the two halves of SKALD generalisation separately, but
// both are the same quasi-identifier step and take the same explanation.
TECHNIQUE_INFO.quasi_categorical = TECHNIQUE_INFO.quasi_identifiers;
TECHNIQUE_INFO.quasi_numerical = TECHNIQUE_INFO.quasi_identifiers;

/** Description for a technique id, or null when there is nothing useful to say. */
export const techniqueInfoFor = (technique: string): string | null =>
	TECHNIQUE_INFO[technique] ?? null;

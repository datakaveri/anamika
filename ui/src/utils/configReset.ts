import type { FormApi } from "final-form";

/**
 * Clear the technique configuration when the dataset changes.
 *
 * Why this is needed: selecting a curated sample calls
 * `applyPrefilledSampleConfig`, which writes `operations` plus per-column
 * technique lists (suppress / masking / quasi_identifiers / ...) into the form.
 * Switching to a different data source used to clear the *dataset* but not the
 * *form*, so the K-Anonymization step still saw `operations` populated and
 * rendered every technique section — each one empty, because the column names
 * belonged to the previous dataset and matched nothing in the new one.
 *
 * That is what produced the wall of blank Suppression / Encryption / Masking /
 * k-anonymity panels after choosing "Upload your own CSV".
 *
 * Clearing the previous data type's whole subtree also matters for correctness,
 * not just display: `data_type` is derived from the file name, so a stale
 * subtree would otherwise linger under the old key and be serialised into the
 * config sent to the enclave.
 *
 * "dp" is preserved because it identifies the flow itself, not a technique
 * choice — it is set on the Option page, long before any dataset is loaded.
 */
export function resetTechniqueConfig(
	form: FormApi,
	values: Record<string, unknown> | null | undefined
): void {
	const previousDataType =
		typeof values?.data_type === "string" ? values.data_type : null;

	const operations = values?.operations;
	const isDpFlow = Array.isArray(operations) && operations.includes("dp");

	form.change("operations", isDpFlow ? ["dp"] : []);

	if (previousDataType) {
		// final-form clears a whole nested subtree when set to undefined.
		form.change(previousDataType, undefined);
	}

	// Join keys are chosen per workbook and never carry across datasets.
	form.change("join_keys", undefined);
}

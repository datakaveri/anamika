/**
 * Configuration that must be present before a run can be submitted.
 *
 * These are all cases where the pipeline would either do nothing useful or fail
 * inside the enclave several steps later, by which point the user has left the
 * form behind. Blocking at the Run button keeps the fix next to the field.
 *
 * Companion to maskingValidation, which covers the narrower case of a column
 * listed under `masking` that would pass through unmasked.
 */

import {
	readSkaldImageState,
	validateSkaldImageConfig,
} from "@/utils/skaldImageConfig";
import { isKmeansQuery, validateKmeansQuery } from "@/utils/dpKmeans";

export type RunBlockerId =
	| "no-technique"
	| "image-config-invalid"
	| "k-missing"
	| "suppression-limit-missing"
	| "nested-submit-disabled"
	| "sheet-join-key-missing"
	/** A key SKALD refuses (CONFIG_UNKNOWN_KEY) would fail the job in the enclave (2026-11-25). */
	| "skald-unknown-key"
	/**
	 * One per problem found, so the suffix carries the query index and the field.
	 *
	 * Every other id above is a singleton check that can fire at most once, which
	 * made ids unique by construction — and callers rely on that, keying rendered
	 * lists by id. A k-means query can fail several rules at once, so a bare
	 * "dp-query-invalid" collided and React dropped rows.
	 */
	| `dp-query-invalid:${string}`;

export interface RunBlocker {
	id: RunBlockerId;
	/** Field label, for a short "fill in X" summary. */
	field: string;
	/** Full sentence shown to the user. */
	message: string;
}

/** True when the user has not supplied a usable number. */
function isMissingNumber(value: unknown): boolean {
	if (value === undefined || value === null || value === "") return true;
	return Number.isNaN(Number(value));
}

/**
 * What stops this configuration from being run, if anything.
 *
 * Reads the LIVE form values, not the merged summary output: Summary.tsx merges
 * defaults over the form before submitting, so a field the user never filled can
 * still arrive here holding a default. Validating the merged shape would pass
 * every time and defeat the point.
 */
export function getRunBlockers(
	values: Record<string, any> | null | undefined,
	datasetFormat?: string | null,
	columnTypes?: Record<string, string>
): RunBlocker[] {
	const blockers: RunBlocker[] = [];
	const operations: string[] = Array.isArray(values?.operations)
		? values.operations
		: [];

	// The DP flow carries its own parameters on its own page, so none of the
	// k-anonymisation rules below apply to it — but its own rules do.
	if (operations.includes("dp")) {
		return getDpBlockers(values, columnTypes);
	}

	const dataType = values?.data_type;

	// Image de-identification has no per-column techniques. Its entire config
	// lives under `skald_image` and `operations` is legitimately empty, so the
	// "nothing configured" rule below would block every image run. SkaldImage
	// already validates this shape inline; this makes the Run button agree with
	// the panel instead of contradicting it.
	if (datasetFormat === "image") {
		const problem = validateSkaldImageConfig(
			readSkaldImageState(values?.[dataType]?.skald_image)
		);
		return problem
			? [{ id: "image-config-invalid", field: "PII Redaction", message: problem }]
			: blockers;
	}

	// "dp" identifies the flow rather than a technique, so it never counts as
	// configured — the same rule KAnonymization.tsx uses to decide whether to
	// show its "nothing configured yet" prompt.
	if (operations.filter((operation) => operation !== "dp").length === 0) {
		return [
			{
				id: "no-technique",
				field: "Configuration",
				message:
					"No technique is configured yet, so the run would return the dataset unchanged. Assign a technique to at least one column above before running.",
			},
		];
	}

	if (!dataType) return blockers;

	const usesSkald = operations.includes("SKALD");
	const usesArx = operations.includes("k_anonymize");
	if (!usesSkald && !usesArx) return blockers;

	// In SKALD's two-pass mode, pass 1 is what CHOOSES k and the suppression
	// limit — the optimiser sweeps a grid and the user picks a cell from the
	// result. SKALD.tsx only renders the two inputs in `no_bounds` mode or once a
	// pass 1 result exists, so requiring them during pass 1 would block the exact
	// run that produces them.
	if (usesSkald && values?.[dataType]?.pass === "pass1") return blockers;

	const k = values?.[dataType]?.k_anonymize?.k;
	if (isMissingNumber(k) || Number(k) < 1) {
		blockers.push({
			id: "k-missing",
			field: "K",
			message:
				"K has no value. Enter 1 or more under K-anonymity Parameters above — it is the group size the output is anonymised to, and the run cannot proceed without it.",
		});
	}

	const suppressionLimit = values?.[dataType]?.suppression_limit;
	// 0 is a deliberate, meaningful setting here ("accept no suppression"), so it
	// has to pass — only an absent or out-of-range value blocks.
	if (
		isMissingNumber(suppressionLimit) ||
		Number(suppressionLimit) < 0 ||
		Number(suppressionLimit) > 1
	) {
		blockers.push({
			id: "suppression-limit-missing",
			field: "Suppression Limit",
			message:
				"Suppression limit has no value. Enter a share between 0 and 1 under K-anonymity Parameters above.",
		});
	}

	return blockers;
}


/**
 * What stops a differentially private run, if anything.
 *
 * Only k-means is checked for now: mean, histogram and count have required
 * fields on their own controls and a small enough parameter set that the enclave
 * rejecting one is self-explanatory. K-means has eleven parameters, several of
 * them interdependent (max above min, K against the grid size, both attributes
 * numeric and distinct), and its failures come back as a single CONFIG_INVALID
 * once the run is already in flight — so they are worth catching here.
 *
 * The messages are the same strings the fields show, produced by the same
 * function, so the blocker list reads as a summary of the form rather than a
 * second opinion about it.
 */
function getDpBlockers(
	values: Record<string, any> | null | undefined,
	columnTypes?: Record<string, string>
): RunBlocker[] {
	const dataType = values?.data_type;
	if (!dataType) return [];

	const queries = values?.[dataType]?.queries;
	if (!Array.isArray(queries)) return [];

	const blockers: RunBlocker[] = [];
	queries.forEach((query, index) => {
		if (!isKmeansQuery(query)) return;
		const label = queries.length > 1 ? `Query ${index + 1}: ` : "";
		validateKmeansQuery(query, columnTypes).forEach((issue) => {
			blockers.push({
				// issue.key is unique within one query (it names the control), and
				// the query index separates the same field failing in two queries.
				id: `dp-query-invalid:${index}:${issue.key}`,
				field: `${label}${issue.field}`,
				message: `${label}${issue.message}`,
			});
		});
	});

	return blockers;
}

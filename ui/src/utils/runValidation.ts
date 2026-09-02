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

export type RunBlockerId =
	| "no-technique"
	| "image-config-invalid"
	| "k-missing"
	| "suppression-limit-missing";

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
	datasetFormat?: string | null
): RunBlocker[] {
	const blockers: RunBlocker[] = [];
	const operations: string[] = Array.isArray(values?.operations)
		? values.operations
		: [];

	// The DP flow carries its own parameters on its own page. None of the
	// k-anonymisation rules below apply to it.
	if (operations.includes("dp")) return blockers;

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

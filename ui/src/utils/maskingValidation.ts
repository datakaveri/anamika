import { fieldKey } from "@/utils/fieldKey";
import {
	patternToRegex,
	type RegexPattern,
} from "@/components/pages/KAnonymization/Masking/CharacterSelector";

/**
 * Masking columns that would produce no masking at all.
 *
 * A column is only meaningfully masked if the user picked at least one character
 * position, or added at least one *complete* regex rule. "Complete" matters:
 * "Add regex rule" inserts an empty `before` pattern with a blank delimiter, and
 * `patternToRegex` returns "" for it. Counting those would let an untouched,
 * freshly added rule satisfy the check while masking nothing.
 *
 * Without this, a run can be submitted where a column is listed under `masking`
 * but every value passes through unchanged — the pipeline succeeds and the
 * output silently still contains the sensitive field.
 */
export function getIncompleteMaskingColumns(
	values: Record<string, any> | null | undefined,
	dataType: string | null | undefined
): string[] {
	if (!dataType || !values) return [];

	const operations = values.operations;
	if (!Array.isArray(operations) || !operations.includes("masking")) return [];

	const columns = values[dataType]?.masking;
	if (!Array.isArray(columns) || columns.length === 0) return [];

	const params = values[dataType]?.masking_params ?? {};

	return columns.filter((column: unknown): column is string => {
		if (typeof column !== "string") return false;
		const columnParams = params?.[fieldKey(column)] ?? {};

		const characterCount = Array.isArray(columnParams.characters_to_mask)
			? columnParams.characters_to_mask.length
			: 0;
		if (characterCount > 0) return false;

		const patterns: RegexPattern[] = Array.isArray(columnParams.regex_patterns)
			? columnParams.regex_patterns
			: [];
		const hasUsablePattern = patterns.some((pattern) => patternToRegex(pattern) !== "");

		return !hasUsablePattern;
	});
}

export function describeMaskingIssue(columns: string[]): string {
	if (columns.length === 0) return "";
	const list = columns.join(", ");
	return columns.length === 1
		? `"${list}" is set to be masked but no characters or regex rules are selected, so nothing would be masked.`
		: `These columns are set to be masked but have no characters or regex rules selected, so nothing would be masked: ${list}.`;
}

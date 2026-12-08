import { fieldKey } from "@/utils/fieldKey";
import {
	type RegexPattern,
	type RegexLength,
	patternToRegex,
	normalizeRegexLength,
} from "@/components/pages/KAnonymization/Masking/CharacterSelector";

export const transformQuasiIdentifiersForSKALD = (
	selectedQuasiIdentifiers: string[],
	numericalValues: any = {},
	columnTypes: Record<string, "int" | "float" | "string"> = {},
	sizeValues: Record<string, number> = {}
) => {
	const transformedQuasiIdentifiers = {
		categorical: [] as Array<{ column: string }>,
		numerical: [] as Array<{
			column: string;
			type: string;
			size: number;
		}>,
	};

	selectedQuasiIdentifiers.forEach((option) => {
		const columnType = columnTypes[option] || "string";

		if (columnType === "string") {
			// String columns are categorical
			transformedQuasiIdentifiers.categorical.push({
				column: option,
			});
		} else if (columnType === "float") {
			transformedQuasiIdentifiers.numerical.push({
				column: option,
				type: "float",
				size: numericalValues?.[option]?.size || sizeValues[option] || 2,
			});
		} else if (columnType === "int") {
			transformedQuasiIdentifiers.numerical.push({
				column: option,
				type: "int",
				size: numericalValues?.[option]?.size || sizeValues[option] || 2,
			});
		}
	});

	return transformedQuasiIdentifiers;
};

export type MaskingRegexPattern = RegexPattern & {
	regex: string;
	masking_char?: string;
	length?: RegexLength;
};

export const needsTransformation = (quasiIdentifiers: unknown): boolean =>
	Array.isArray(quasiIdentifiers);

export const transformMaskingForConfig = (
	selectedMaskingColumns: string[],
	maskingParams: Record<string, {
		characters_to_mask?: number[];
		masking_char?: string;
		regex_patterns?: RegexPattern[];
	}> = {}
): Array<{
	column: string;
	masking_char: string;
	characters_to_mask?: number[];
	apply_order: string[];
	regex_patterns?: MaskingRegexPattern[];
}> => {
	return selectedMaskingColumns.map((column) => {
		// Keyed by fieldKey: identical to the column for ordinary names.
		const params = maskingParams[fieldKey(column)] || maskingParams[column] || {};
		const maskingChar = params.masking_char || "*";

		const result: {
			column: string;
			masking_char: string;
			characters_to_mask?: number[];
			apply_order: string[];
			regex_patterns?: MaskingRegexPattern[];
		} = { column, masking_char: maskingChar, apply_order: ["characters", "regex"] };

		let charactersToMask: number[] = [];
		if (Array.isArray(params.characters_to_mask)) {
			charactersToMask = params.characters_to_mask
				.filter((i): i is number => typeof i === "number" && i >= 1)
				.sort((a, b) => a - b);
		}
		if (charactersToMask.length > 0) {
			result.characters_to_mask = charactersToMask;
		}

		const validPatterns = (Array.isArray(params.regex_patterns) ? params.regex_patterns : []).filter(
			(p) => (p.type === "in_between" ? p.start || p.end : p.delimiter)
		);
		if (validPatterns.length > 0) {
			result.regex_patterns = validPatterns
				.map((p) => {
					const regex = patternToRegex(p);
					if (!regex) return null;
					const out: MaskingRegexPattern = { ...p, regex };
					if (p.masking_char) out.masking_char = p.masking_char;
					if (p.type === "before" || p.type === "after") {
						const normalized = normalizeRegexLength(p.length);
						if (normalized !== undefined) out.length = normalized;
					}
					return out;
				})
				.filter((p): p is MaskingRegexPattern => p !== null);
		}

		return result;
	});
};

export const needsMaskingTransformation = (masking: unknown): boolean =>
	Array.isArray(masking);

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


export const needsTransformation = (quasiIdentifiers: any): boolean => {
	return Array.isArray(quasiIdentifiers);
};

export const transformMaskingForConfig = (
	selectedMaskingColumns: string[],
	maskingParams: Record<string, {
		characters_to_mask?: number[];
		masking_char?: string;
	}> = {}
): Array<{
	column: string;
	masking_char: string;
	characters_to_mask: number[];
}> => {
	return selectedMaskingColumns.map((column) => {
		const params = maskingParams[column] || {};
		
		const maskingChar = params.masking_char ||'*';
		
		let charactersToMask: number[] = [];
		if (Array.isArray(params.characters_to_mask)) {
			charactersToMask = params.characters_to_mask.filter(
				(index): index is number => typeof index === 'number' && index >= 0
			).sort((a, b) => a - b);
		}
		
		return {
			column,
			masking_char: maskingChar,
			characters_to_mask: charactersToMask,
		};
	});
};

export const needsMaskingTransformation = (masking: any): boolean => {
	return Array.isArray(masking);
};

/**
 * Transforms quasi_identifiers from array format to SKALD format
 * @param selectedQuasiIdentifiers - Array of selected quasi identifier column names
 * @param numericalValues - Object containing numerical configuration for each column
 * @param columnTypes - Object containing detected types for each column
 * @returns Transformed quasi_identifiers object with categorical and numerical arrays
 */
export const transformQuasiIdentifiersForSKALD = (
	selectedQuasiIdentifiers: string[],
	numericalValues: any = {},
	columnTypes: Record<string, "int" | "float" | "string"> = {}
) => {
	const transformedQuasiIdentifiers = {
		categorical: [] as Array<{ column: string }>,
		numerical: [] as Array<{
			column: string;
			encode: boolean;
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
			// Float columns are always encoded
			transformedQuasiIdentifiers.numerical.push({
				column: option,
				encode: true,
				type: "float",
				size: numericalValues?.[option]?.size || 2,
			});
		} else if (columnType === "int") {
			// Int columns - user can choose to encode or not
			const encodeValue = numericalValues?.[option]?.encode;
			const numericalConfig = {
				column: option,
				encode: typeof encodeValue === 'boolean' ? encodeValue : false,
				type: "int",
				size: numericalValues?.[option]?.size || 2,
			};
			transformedQuasiIdentifiers.numerical.push(numericalConfig);
		}
	});

	return transformedQuasiIdentifiers;
};

/**
 * Checks if quasi_identifiers need transformation
 * @param quasiIdentifiers - The quasi_identifiers value to check
 * @returns true if it's an array (needs transformation), false otherwise
 */
export const needsTransformation = (quasiIdentifiers: any): boolean => {
	return Array.isArray(quasiIdentifiers);
};


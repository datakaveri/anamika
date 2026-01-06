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


export const needsTransformation = (quasiIdentifiers: any): boolean => {
	return Array.isArray(quasiIdentifiers);
};

export const transformMaskingForConfig = (
	selectedMaskingColumns: string[],
	maskingParams: Record<string, {
		start_digits?: number | string;
		end_digits?: number | string;
		masking_character?: string;
	}> = {}
): Array<{
	column: string;
	start_digits: number;
	end_digits: number;
	masking_character: string;
}> => {
	return selectedMaskingColumns.map((column) => {
		const params = maskingParams[column] || {};
		
		return {
			column,
			start_digits: typeof params.start_digits === 'string' 
				? parseInt(params.start_digits, 10) || 0 
				: params.start_digits || 0,
			end_digits: typeof params.end_digits === 'string' 
				? parseInt(params.end_digits, 10) || 0 
				: params.end_digits || 0,
			masking_character: params.masking_character || '*',
		};
	});
};

export const needsMaskingTransformation = (masking: any): boolean => {
	return Array.isArray(masking);
};

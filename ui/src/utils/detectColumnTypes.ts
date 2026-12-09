/**
 * Detects the data type of a column based on sample values
 * @param datasetResponse - Array of dataset rows
 * @param columnName - Name of the column to check
 * @returns 'int' | 'float' | 'string'
 */
export const detectColumnType = (
	datasetResponse: any[],
	columnName: string
): "int" | "float" | "string" => {
	if (!datasetResponse || datasetResponse.length === 0) {
		return "string";
	}

	// Sample multiple rows to determine type
	const sampleSize = Math.min(10, datasetResponse.length);
	let hasFloat = false;
	let hasInt = false;
	let hasString = false;

	for (let i = 0; i < sampleSize; i++) {
		const value = datasetResponse[i][columnName];

		// Skip null/undefined values
		if (value === null || value === undefined || value === "") {
			continue;
		}

		// Convert to string and check
		const strValue = String(value).trim();

		// Check if it's a number
		const numValue = Number(strValue);

		if (!isNaN(numValue) && strValue !== "") {
			// It's a valid number
			if (strValue.includes(".") || !Number.isInteger(numValue)) {
				hasFloat = true;
			} else {
				hasInt = true;
			}
		} else {
			hasString = true;
		}
	}

	// Determine the type based on what we found
	if (hasString) {
		return "string";
	} else if (hasFloat) {
		return "float";
	} else if (hasInt) {
		return "int";
	}

	return "string"; // Default fallback
};

/**
 * Detects types for all columns in the dataset
 * @param datasetResponse - Array of dataset rows
 * @returns Record of column names to their detected types
 */
export const detectAllColumnTypes = (
	datasetResponse: any[]
): Record<string, "int" | "float" | "string"> => {
	if (!datasetResponse || datasetResponse.length === 0) {
		return {};
	}

	const columnTypes: Record<string, "int" | "float" | "string"> = {};
	const firstRow = datasetResponse[0];

	// Get all column names from the first row
	Object.keys(firstRow).forEach((columnName) => {
		columnTypes[columnName] = detectColumnType(datasetResponse, columnName);
	});

	return columnTypes;
};


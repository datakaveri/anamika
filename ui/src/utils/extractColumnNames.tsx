/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Extracts column names from a dataset object array
 * @param dataObject - Array of objects representing the dataset
 * @returns Array of column names as strings
 */
export const extractColumnNames = (dataObject: any[]): string[] => {
	if (!dataObject || dataObject.length === 0) {
		return [];
	}

	// Get keys from the first object in the array
	const columns = Object.keys(dataObject[0]);

	// Filter out 'id' and 'S.No' as these are typically internal identifiers
	return columns.filter((col) => col !== "id" && col !== "S.No");
};


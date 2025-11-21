/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Utility functions to get available columns for each K-Anonymization operation
 * based on previously selected columns in the pipeline
 */

/**
 * Get available columns for Suppression (all columns)
 */
export const getAvailableColumnsForSuppression = (
	allColumns: string[]
): string[] => {
	return allColumns;
};

/**
 * Get available columns for Pseudonymization (excluding suppressed)
 */
export const getAvailableColumnsForPseudonymization = (
	allColumns: string[],
	formValues: any,
	dataType: string
): string[] => {
	const suppressedColumns = formValues[dataType]?.suppress || [];
	return allColumns.filter((col) => !suppressedColumns.includes(col));
};

/**
 * Get available columns for Encryption (excluding suppressed and pseudonymized)
 */
export const getAvailableColumnsForEncryption = (
	allColumns: string[],
	formValues: any,
	dataType: string
): string[] => {
	const suppressedColumns = formValues[dataType]?.suppress || [];
	const pseudonymizedColumns = formValues[dataType]?.pseudonymize || [];
	const usedColumns = [...suppressedColumns, ...pseudonymizedColumns];
	return allColumns.filter((col) => !usedColumns.includes(col));
};

/**
 * Get available columns for ARX/SKALD (excluding suppressed, pseudonymized, and encrypted)
 */
export const getAvailableColumnsForGeneralization = (
	allColumns: string[],
	formValues: any,
	dataType: string
): string[] => {
	const suppressedColumns = formValues[dataType]?.suppress || [];
	const pseudonymizedColumns = formValues[dataType]?.pseudonymize || [];
	const encryptedColumns = formValues[dataType]?.encrypt || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
	];
	return allColumns.filter((col) => !usedColumns.includes(col));
};

export const getAvailableColumnsForSensitive = (
	allColumns: string[],
	formValues: any,
	dataType: string
): string[] => {
	const suppressedColumns = formValues[dataType]?.suppress || [];
	const pseudonymizedColumns = formValues[dataType]?.pseudonymize || [];
	const encryptedColumns = formValues[dataType]?.encrypt || [];
	const generalizeColumns = formValues[dataType]?.generalize || [];
	const usedColumns = [...suppressedColumns, ...pseudonymizedColumns, ...encryptedColumns, ...generalizeColumns];
	return allColumns.filter((col) => !usedColumns.includes(col));
};

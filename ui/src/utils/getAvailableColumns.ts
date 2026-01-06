/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Utility functions to get available columns for each K-Anonymization operation
 * based on previously selected columns in the pipeline
 */

export const getAvailableColumnsForSuppression = (
	allColumns: string[]
): string[] => {
	return allColumns;
};

export const getAvailableColumnsForPseudonymization = (
	allColumns: string[],
	formValues: any,
	dataType: string
): string[] => {
	const suppressedColumns = formValues[dataType]?.suppress || [];
	return allColumns.filter((col) => !suppressedColumns.includes(col));
};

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

export const getAvailableColumnsForHashingWithoutSalt = (
	allColumns: string[],
	formValues: any,
	dataType: string
): string[] => {
	const suppressedColumns = formValues[dataType]?.suppress || [];
	const pseudonymizedColumns = formValues[dataType]?.pseudonymize || [];
	const encryptedColumns = formValues[dataType]?.encrypt || [];
	const generalizeColumns = formValues[dataType]?.generalize || [];
	const hashingWithSaltColumns = formValues[dataType]?.hashing_with_salt || [];
	const maskingColumns = formValues[dataType]?.masking || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
		...generalizeColumns,
		...hashingWithSaltColumns,
		...maskingColumns,
	];
	return allColumns.filter((col) => !usedColumns.includes(col));
};

export const getAvailableColumnsForHashingWithSalt = (
	allColumns: string[],
	formValues: any,
	dataType: string
): string[] => {
	const suppressedColumns = formValues[dataType]?.suppress || [];
	const pseudonymizedColumns = formValues[dataType]?.pseudonymize || [];
	const encryptedColumns = formValues[dataType]?.encrypt || [];
	const generalizeColumns = formValues[dataType]?.generalize || [];
	const hashingWithoutSaltColumns = formValues[dataType]?.hashing_without_salt || [];
	const maskingColumns = formValues[dataType]?.masking || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
		...generalizeColumns,
		...hashingWithoutSaltColumns,
		...maskingColumns,
	];
	return allColumns.filter((col) => !usedColumns.includes(col));
};

export const getAvailableColumnsForMasking = (
	allColumns: string[],
	formValues: any,
	dataType: string
): string[] => {
	const suppressedColumns = formValues[dataType]?.suppress || [];
	const pseudonymizedColumns = formValues[dataType]?.pseudonymize || [];
	const encryptedColumns = formValues[dataType]?.encrypt || [];
	const generalizeColumns = formValues[dataType]?.generalize || [];
	const hashingWithoutSaltColumns = formValues[dataType]?.hashing_without_salt || [];
	const hashingWithSaltColumns = formValues[dataType]?.hashing_with_salt || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
		...generalizeColumns,
		...hashingWithoutSaltColumns,
		...hashingWithSaltColumns,
	];
	return allColumns.filter((col) => !usedColumns.includes(col));
};

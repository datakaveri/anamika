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
	const hashingWithSaltColumns = formValues[dataType]?.hashing_with_salt || [];
	const maskingColumns = formValues[dataType]?.masking || [];
	const tokenizationColumns = formValues[dataType]?.tokenization || [];
	const charcloakColumns = formValues[dataType]?.charcloak || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
		...hashingWithSaltColumns,
		...maskingColumns,
		...tokenizationColumns,
		...charcloakColumns,
	];
	const preferredQI = ["Age", "PIN Code", "Gender", "Blood Group"];
	const preferredByCanonicalName = new Map(
		allColumns.map((column) => [column.trim().toLowerCase(), column]),
	);
	const preferredExistingColumns = preferredQI
		.map((column) => preferredByCanonicalName.get(column.toLowerCase()))
		.filter(Boolean) as string[];

	return preferredExistingColumns.filter((col) => !usedColumns.includes(col));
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
	const tokenizationColumns = formValues[dataType]?.tokenization || [];
	const charcloakColumns = formValues[dataType]?.charcloak || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
		...generalizeColumns,
		...tokenizationColumns,
		...charcloakColumns,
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
	const maskingColumns = formValues[dataType]?.masking || [];
	const tokenizationColumns = formValues[dataType]?.tokenization || [];
	const charcloakColumns = formValues[dataType]?.charcloak || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
		...generalizeColumns,
		...maskingColumns,
		...tokenizationColumns,
		...charcloakColumns,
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
	const hashingWithSaltColumns = formValues[dataType]?.hashing_with_salt || [];
	const tokenizationColumns = formValues[dataType]?.tokenization || [];
	const charcloakColumns = formValues[dataType]?.charcloak || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
		...generalizeColumns,
		...hashingWithSaltColumns,
		...tokenizationColumns,
		...charcloakColumns,
	];
	return allColumns.filter((col) => !usedColumns.includes(col));
};

export const getAvailableColumnsForTokenization = (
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
	const charcloakColumns = formValues[dataType]?.charcloak || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
		...generalizeColumns,
		...hashingWithSaltColumns,
		...maskingColumns,
		...charcloakColumns,
	];
	return allColumns.filter((col) => !usedColumns.includes(col));
};

export const getAvailableColumnsForCharcloak = (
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
	const tokenizationColumns = formValues[dataType]?.tokenization || [];
	const usedColumns = [
		...suppressedColumns,
		...pseudonymizedColumns,
		...encryptedColumns,
		...generalizeColumns,
		...hashingWithSaltColumns,
		...maskingColumns,
		...tokenizationColumns,
	];
	return allColumns.filter((col) => !usedColumns.includes(col));
};

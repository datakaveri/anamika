/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Which columns each K-Anonymization technique may still be given.
 *
 * A column gets exactly one technique. Every panel therefore offers the dataset
 * minus whatever the *other* techniques have already claimed — its own claims
 * stay in the list, or MUI would render the current selection as blank.
 *
 * This used to be nine hand-written subtraction lists, one per technique, each
 * naming its siblings literally. They drifted: suppression subtracted nothing at
 * all, encryption knew about only two of its eight siblings, sensitive missed
 * hashing and masking, and nothing anywhere subtracted free-text. The gaps were
 * one-directional, so whether a double assignment was blocked depended on which
 * panel the user happened to open first. One list, derived once, cannot drift.
 */

/**
 * Techniques whose form field holds a plain array of column names.
 *
 * `generalize` rather than `quasi_identifiers`: the two are written together and
 * hold the same columns, so counting both would be counting twice.
 */
export const COLUMN_CLAIMING_TECHNIQUES = [
	"suppress",
	"pseudonymize",
	"encrypt",
	"generalize",
	"hashing_with_salt",
	"masking",
	"tokenization",
	"charcloak",
	"free_text_anonymization",
] as const;

export type ColumnClaimingTechnique = (typeof COLUMN_CLAIMING_TECHNIQUES)[number];

const asColumnList = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/**
 * Columns already spoken for by a technique other than `exclude`.
 *
 * `exclude` is the panel doing the asking, so its own selections are not
 * claimed against it.
 */
export const getClaimedColumns = (
	formValues: any,
	dataType: string,
	exclude?: ColumnClaimingTechnique
): string[] => {
	const slice = formValues?.[dataType];
	const claimed = new Set<string>();
	COLUMN_CLAIMING_TECHNIQUES.forEach((technique) => {
		if (technique === exclude) return;
		asColumnList(slice?.[technique]).forEach((col) => claimed.add(col));
	});
	return Array.from(claimed);
};

/**
 * Columns claimed by more than one technique, as column → techniques.
 *
 * The selectors make this unreachable by hand, but a config restored from a
 * saved session or applied by the Privacy Assistant bypasses them entirely and
 * can carry one. Silently applying two actions to a column — or, worse,
 * suppressing a column the user also configured to be encrypted — is worth
 * saying out loud. The DICOM equivalent is `findDoubleAssignedTags`.
 */
export const findDoubleAssignedColumns = (
	formValues: any,
	dataType: string
): Record<string, ColumnClaimingTechnique[]> => {
	const slice = formValues?.[dataType];
	const claims: Record<string, ColumnClaimingTechnique[]> = {};
	COLUMN_CLAIMING_TECHNIQUES.forEach((technique) => {
		asColumnList(slice?.[technique]).forEach((col) => {
			claims[col] = [...(claims[col] ?? []), technique];
		});
	});
	return Object.fromEntries(Object.entries(claims).filter(([, list]) => list.length > 1));
};

/** The dataset minus every column another technique has taken. */
const availableFor =
	(technique: ColumnClaimingTechnique) =>
	(allColumns: string[], formValues: any, dataType: string): string[] => {
		const claimed = new Set(getClaimedColumns(formValues, dataType, technique));
		return allColumns.filter((col) => !claimed.has(col));
	};

export const getAvailableColumnsForSuppression = availableFor("suppress");
export const getAvailableColumnsForPseudonymization = availableFor("pseudonymize");
export const getAvailableColumnsForEncryption = availableFor("encrypt");
export const getAvailableColumnsForHashingWithSalt = availableFor("hashing_with_salt");
export const getAvailableColumnsForMasking = availableFor("masking");
export const getAvailableColumnsForTokenization = availableFor("tokenization");
export const getAvailableColumnsForCharcloak = availableFor("charcloak");
export const getAvailableColumnsForFreeTextAnonymization = availableFor(
	"free_text_anonymization"
);


/**
 * The ARX/SKALD sensitive attribute.
 *
 * Not one of the claiming techniques — it labels a column rather than
 * transforming it — but it still cannot name a column another technique is
 * about to change, so it subtracts all of them and claims none.
 */
export const getAvailableColumnsForSensitive = (
	allColumns: string[],
	formValues: any,
	dataType: string
): string[] => {
	const claimed = new Set(getClaimedColumns(formValues, dataType));
	return allColumns.filter((col) => !claimed.has(col));
};

/**
 * Quasi-identifiers, which are generalized rather than removed.
 *
 * Two things separate this from the others: it prefers a known demo set when the
 * dataset happens to contain it, and otherwise it only offers integer columns,
 * because the generalization UI builds numeric ranges.
 */
export const getAvailableColumnsForGeneralization = (
	allColumns: string[],
	formValues: any,
	dataType: string,
	columnTypes: Record<string, "int" | "float" | "string"> = {}
): string[] => {
	const claimed = new Set(getClaimedColumns(formValues, dataType, "generalize"));

	const preferredQI = ["Age", "PIN Code", "Gender", "Blood Group"];
	const canonicalMap = new Map(
		allColumns.map((column) => [column.trim().toLowerCase(), column])
	);
	const preferredExistingColumns = preferredQI
		.map((column) => canonicalMap.get(column.toLowerCase()))
		.filter(Boolean) as string[];

	// Use demo columns when the dataset contains the known preferred columns,
	// otherwise fall back to all integer columns not already used in preprocessing.
	if (preferredExistingColumns.length > 0) {
		return preferredExistingColumns.filter((col) => !claimed.has(col));
	}

	return allColumns.filter((col) => !claimed.has(col) && columnTypes[col] === "int");
};

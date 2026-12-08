import { Alert, Box, Chip, MenuItem, Typography } from "@mui/material";
import { Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { TECHNIQUE_INFO } from "@/components/pages/KAnonymization/techniqueInfo";
import { useSelector } from "react-redux";
import { useConfigColumns } from "@/components/pages/KAnonymization/configColumns";
import { getAvailableColumnsForMasking } from "@/utils/getAvailableColumns";
import { getLocalDatasetPreviewRows } from "@/store/localDataset/localDatasetSlice";
import { CharacterSelector } from "./CharacterSelector";
import { getIncompleteMaskingColumns } from "@/utils/maskingValidation";
import { getDefaultMaskingMode } from "@/utils/maskingDefaults";
import { fieldKey } from "@/utils/fieldKey";
import { valuesAtPath } from "@/utils/nestedJson";
import "./Masking.scss";

export const Masking = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const datasetColumns = useConfigColumns();
	const localDatasetPreviewRows = useSelector(getLocalDatasetPreviewRows);
	const availableColumns = getAvailableColumnsForMasking(datasetColumns, values, values.data_type);
	const checkboxData = availableColumns.map((col) => ({ label: col, value: col }));
	const selectedMaskingColumns = values[values.data_type]?.masking || [];

	const getSampleValues = (column: string): string[] => {
		if (localDatasetPreviewRows.length === 0) return [];
		// valuesAtPath: a nested JSON column is a path into each record.
		return Array.from(
			new Set(valuesAtPath(localDatasetPreviewRows as Record<string, unknown>[], column))
		).map((v) => String(v ?? ""));
	};

	const base = `${values.data_type}.masking_params`;
	const change = (column: string, field: string, value: unknown) =>
		form.change(`${base}.${fieldKey(column)}.${field}`, value);

	// Selecting a column to mask does nothing on its own — the pipeline needs to
	// know WHICH characters. Flag columns that would pass through unchanged.
	const incompleteColumns = getIncompleteMaskingColumns(values, values.data_type);

	return (
		<div className="formComponent">
			<Typography variant="h5">Masking</Typography>
			<InfoIconContainer
				label="Masking attributes"
				tooltipText={TECHNIQUE_INFO.masking}
			>
				<Select
					multiple
					name={`${values.data_type}.masking`}
					margin="dense"
					renderValue={(selected: string[]) => (
						<Box
							sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}
						>
							{selected.map((value) => (
								<Chip key={value} label={value} />
							))}
						</Box>
					)}
				>
					{checkboxData.map(({ label, value }) => (
						<MenuItem key={value} value={value}>
							{label}
						</MenuItem>
					))}
				</Select>
			</InfoIconContainer>

			{incompleteColumns.length > 0 && (
				<Alert severity="warning" sx={{ mt: 2 }}>
					<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
						{incompleteColumns.length === 1
							? "1 column has no masking rule yet"
							: `${incompleteColumns.length} columns have no masking rule yet`}
					</Typography>
					<Typography variant="body2">
						Select at least one character position, or add a regex rule, for:{" "}
						<strong>{incompleteColumns.join(", ")}</strong>. Without one, these values
						are written to the output unchanged.
					</Typography>
				</Alert>
			)}

			{selectedMaskingColumns.length > 0 && (
				<Box sx={{ mt: 3 }}>
					{selectedMaskingColumns.map((column: string) => {
						const sampleValues = getSampleValues(column);
						const maskingParams = values[values.data_type]?.masking_params?.[fieldKey(column)] || {};
						const selectedIndices = Array.isArray(maskingParams.characters_to_mask)
							? maskingParams.characters_to_mask
							: [];
						const regexPatterns = Array.isArray(maskingParams.regex_patterns)
							? maskingParams.regex_patterns
							: [];
						// Respect data that's already there (e.g. loaded from a suggestion) before
						// falling back to the sample-length heuristic, so switching columns never
						// hides rules the user or an assistant already configured.
						const mode =
							maskingParams.mask_mode ||
							(selectedIndices.length > 0
								? "index"
								: regexPatterns.length > 0
									? "regex"
									: getDefaultMaskingMode(sampleValues));

						return (
							<CharacterSelector
								key={column}
								column={column}
								sampleValues={sampleValues}
								selectedIndices={selectedIndices}
								maskingChar={maskingParams.masking_char}
								regexPatterns={regexPatterns}
								mode={mode}
								onModeChange={(m) => change(column, "mask_mode", m)}
								onIndicesChange={(indices) => change(column, "characters_to_mask", indices)}
								onMaskingCharChange={(char) => change(column, "masking_char", char)}
								onRegexPatternsChange={(p) => change(column, "regex_patterns", p)}
							/>
						);
					})}
				</Box>
			)}
		</div>
	);
};

export default Masking;

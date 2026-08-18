import { Alert, Box, Chip, MenuItem, Typography } from "@mui/material";
import { Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForMasking } from "@/utils/getAvailableColumns";
import { getLocalDatasetPreviewRows } from "@/store/localDataset/localDatasetSlice";
import { CharacterSelector } from "./CharacterSelector";
import { getIncompleteMaskingColumns } from "@/utils/maskingValidation";
import "./Masking.scss";

export const Masking = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const localDatasetPreviewRows = useSelector(getLocalDatasetPreviewRows);
	const availableColumns = getAvailableColumnsForMasking(datasetColumns, values, values.data_type);
	const checkboxData = availableColumns.map((col) => ({ label: col, value: col }));
	const selectedMaskingColumns = values[values.data_type]?.masking || [];

	const getSampleValues = (column: string): string[] => {
		if (localDatasetPreviewRows.length === 0) return [];
		return Array.from(
			new Set(localDatasetPreviewRows.map((row: Record<string, unknown>) => row[column]))
		).map((v) => String(v ?? ""));
	};

	const base = `${values.data_type}.masking_params`;
	const change = (column: string, field: string, value: unknown) => form.change(`${base}.${column}.${field}`, value);

	// Selecting a column to mask does nothing on its own — the pipeline needs to
	// know WHICH characters. Flag columns that would pass through unchanged.
	const incompleteColumns = getIncompleteMaskingColumns(values, values.data_type);

	return (
		<div className="formComponent">
			<Typography variant="h5">Masking</Typography>
			<InfoIconContainer
				label="Masking attributes"
				tooltipText={`
					Masking replaces sensitive data characters with symbols while preserving the format. Selected columns will have their characters replaced based on the masking parameters you configure.
				`}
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
					{selectedMaskingColumns.map((column: string, index: number) => {
						const sampleValues = getSampleValues(column);
						const maskingParams = values[values.data_type]?.masking_params?.[column] || {};
						const selectedIndices = Array.isArray(maskingParams.characters_to_mask)
							? maskingParams.characters_to_mask
							: [];
						const regexPatterns = Array.isArray(maskingParams.regex_patterns)
							? maskingParams.regex_patterns
							: [];

						return (
							<CharacterSelector
								key={index}
								column={column}
								sampleValues={sampleValues}
								selectedIndices={selectedIndices}
								maskingChar={maskingParams.masking_char}
								regexPatterns={regexPatterns}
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

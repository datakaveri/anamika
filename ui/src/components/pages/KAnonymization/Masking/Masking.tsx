import { Box, Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import { Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForMasking } from "@/utils/getAvailableColumns";
import { getLocalDatasetPreviewRows } from "@/store/localDataset/localDatasetSlice";
import { CharacterSelector } from "./CharacterSelector";
import "./Masking.scss";

export const Masking = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const localDatasetPreviewRows = useSelector(getLocalDatasetPreviewRows);
	const checkboxData: any[] = [];

	const availableColumns = getAvailableColumnsForMasking(
		datasetColumns,
		values,
		values.data_type
	);

	availableColumns.forEach((col) => {
		checkboxData.push({
			label: col,
			value: col,
		});
	});

	const selectedMaskingColumns =
		values[values.data_type]?.masking || [];


	// Extract sample values for a column
	const getSampleValues = (column: string): string[] => {
		if (localDatasetPreviewRows.length === 0) return [];
		const samples = localDatasetPreviewRows.map((row: any) => row[column]);
		return Array.from(new Set(samples));
	};

	const handleCharacterToggle = (column: string, indices: number[]) => {
		form.change(`${values.data_type}.masking_params.${column}.characters_to_mask`, indices);
	};

	const handleMaskingCharChange = (column: string, char: string) => {
		form.change(`${values.data_type}.masking_params.${column}.masking_char`, char);
	};

	return (
		<div className="formComponent">
			<Typography variant="h5">Masking</Typography>
			<FormLabel>
				What attributes should be masked?
			</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Masking replaces sensitive data characters with symbols while preserving the format. Selected columns will have their characters replaced based on the masking parameters you configure.
				`}
			>
				<Select
					multiple
					name={`${values.data_type}.masking`}
					formControlProps={{ margin: "normal" }}
					renderValue={(selected: any) => (
						<Box
							sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}
						>
							{selected.map((value) => (
								<Chip key={value} label={value} />
							))}
						</Box>
					)}
				>
					{checkboxData.map((el: any, index) => (
						<MenuItem value={el.value} key={index}>
							{el.label}
						</MenuItem>
					))}
				</Select>
			</InfoIconContainer>

			{selectedMaskingColumns.length > 0 && (
				<Box sx={{ mt: 3 }}>
					{selectedMaskingColumns.map((column: string, index: number) => {
						const sampleValues = getSampleValues(column);
						const maskingParams = values[values.data_type]?.masking_params?.[column] || {};
						const selectedIndices = Array.isArray(maskingParams.characters_to_mask) 
							? maskingParams.characters_to_mask 
							: [];
						const maskingChar = maskingParams.masking_char || "*";

						return (
							<CharacterSelector
								key={index}
								column={column}
								sampleValues={sampleValues}
								selectedIndices={selectedIndices}
								maskingChar={maskingChar}
								onIndicesChange={(indices) => handleCharacterToggle(column, indices)}
								onMaskingCharChange={(char) => handleMaskingCharChange(column, char)}
							/>
						);
					})}
				</Box>
			)}
		</div>
	);
};

export default Masking;

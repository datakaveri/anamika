import { Box, Chip, MenuItem, Typography } from "@mui/material";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { TECHNIQUE_INFO } from "@/components/pages/KAnonymization/techniqueInfo";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForSuppression } from "@/utils/getAvailableColumns";

export const Suppression = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const checkboxData: CheckboxData[] = [];

	// Suppression used to offer the whole dataset, which made it the one panel
	// that could always double-claim a column another technique had taken —
	// including the contradictory case of suppressing a column the user had also
	// configured to be encrypted or masked.
	const availableColumns = getAvailableColumnsForSuppression(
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

	return (
		<div className="formComponent">
			<Typography variant="h5"> Attribute Suppression </Typography>
			<InfoIconContainer
				label="Suppression attributes"
				tooltipText={TECHNIQUE_INFO.suppress}
			>
				<Select
					multiple
					name={`${values.data_type}.suppress`}
					margin="dense"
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
		</div>
	);
};

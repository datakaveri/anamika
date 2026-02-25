import { Box, Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForCharcloak } from "@/utils/getAvailableColumns";

export const Charcloak = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const checkboxData: CheckboxData[] = [];

	const availableColumns = getAvailableColumnsForCharcloak(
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
			<Typography variant="h5">Charcloak</Typography>
			<FormLabel>
				What attributes should be charcloaked?
			</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Charcloak replaces sensitive data with character-level obfuscation. Selected columns will be processed using the charcloak algorithm.
				`}
			>
				<Select
					multiple
					name={`${values.data_type}.charcloak`}
					margin="normal"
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
					{checkboxData.map((el: CheckboxData, index) => (
						<MenuItem value={el.value as string} key={index}>
							{el.label}
						</MenuItem>
					))}
				</Select>
			</InfoIconContainer>
		</div>
	);
};

export default Charcloak;

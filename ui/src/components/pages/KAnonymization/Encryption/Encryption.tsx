import { Box, Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForEncryption } from "@/utils/getAvailableColumns";

export const Encryption = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const checkboxData: CheckboxData[] = [];

	// Get available columns (excluding suppressed and pseudonymized)
	const availableColumns = getAvailableColumnsForEncryption(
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
			<Typography variant="h5">Encryption</Typography>
			<FormLabel>What attributes should be encrypted?</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Encryption is the process of encoding data to prevent unauthorized access. Selected columns will be encrypted using a secure encryption algorithm.
				`}
			>
				<Select
					multiple
					name={`${values.data_type}.encrypt`}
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
		</div>
	);
};

export default Encryption;

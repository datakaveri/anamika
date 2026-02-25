import { Box, Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForTokenization } from "@/utils/getAvailableColumns";

export const Tokenization = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const checkboxData: CheckboxData[] = [];

	const availableColumns = getAvailableColumnsForTokenization(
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
			<Typography variant="h5">Tokenization</Typography>
			<FormLabel>
				What attributes should be tokenized?
			</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Tokenization replaces sensitive data values with unique tokens. Selected columns will be tokenized with prefix "TK-" and 8 digits.
				`}
			>
				<Select
					multiple
					name={`${values.data_type}.tokenization`}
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

export default Tokenization;

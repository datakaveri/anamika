import { Box, Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForHashingWithoutSalt } from "@/utils/getAvailableColumns";

export const HashingWithoutSalt = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const checkboxData: CheckboxData[] = [];

	const availableColumns = getAvailableColumnsForHashingWithoutSalt(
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
			<Typography variant="h5">Hashing (Without Salt)</Typography>
			<FormLabel>
				What attributes should be hashed without salt?
			</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Hashing without salt is a one-way transformation of data values. Selected columns will be hashed using a cryptographic hash function without adding salt, making them irreversible but potentially vulnerable to rainbow table attacks.
				`}
			>
				<Select
					multiple
					name={`${values.data_type}.hashing_without_salt`}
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

export default HashingWithoutSalt;

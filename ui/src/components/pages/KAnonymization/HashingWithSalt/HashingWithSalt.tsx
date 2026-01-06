import { Box, Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForHashingWithSalt } from "@/utils/getAvailableColumns";

export const HashingWithSalt = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const checkboxData: CheckboxData[] = [];

	const availableColumns = getAvailableColumnsForHashingWithSalt(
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
			<Typography variant="h5">Hashing (With Salt)</Typography>
			<FormLabel>
				What attributes should be hashed with salt?
			</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Hashing with salt adds a random value to the data before hashing, providing enhanced security against rainbow table attacks. Selected columns will be hashed using a cryptographic hash function with salt.
				`}
			>
				<Select
					multiple
					name={`${values.data_type}.hashing_with_salt`}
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

export default HashingWithSalt;

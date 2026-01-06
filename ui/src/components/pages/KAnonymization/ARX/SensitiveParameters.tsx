import { Select } from "mui-rff";
import { MenuItem, Box, Chip, FormLabel } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForSensitive } from "@/utils/getAvailableColumns";

const SensitiveParameters = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);

	// Get available columns (excluding suppressed, pseudonymized, and encrypted)
	const options = getAvailableColumnsForSensitive(
		datasetColumns,
		values,
		values.data_type
	);

	return (
		<>
			<FormLabel>Select Sensitive Columns :</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Sensitive columns are columns that contain sensitive information that should not be released to the public.
				`}
			>
				<Select
					multiple
					required={true}
					name={`${values.data_type}.sensitive_column`}
					formControlProps={{ margin: "normal" }}
					renderValue={(selected: any) => (
						<Box
							sx={{
								display: "flex",
								flexWrap: "wrap",
								gap: 0.5,
							}}
						>
							{selected.map((value: string) => (
								<Chip key={value} label={value} />
							))}
						</Box>
					)}
				>
					{options.map((option, index) => (
						<MenuItem value={option} key={index}>
							{option}
						</MenuItem>
					))}
				</Select>
			</InfoIconContainer>
		</>
	);
};

export default SensitiveParameters;

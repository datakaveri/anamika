import { Select } from "mui-rff";
import { MenuItem, Box, Chip, FormLabel } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getAvailableColumnsForGeneralization } from "@/utils/getAvailableColumns";

const QuasiIdentifierSelector = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);

	// Get available columns (excluding suppressed, pseudonymized, and encrypted)
	const options = getAvailableColumnsForGeneralization(
		datasetColumns,
		values,
		values.data_type
	);

	return (
		<>
			<FormLabel>Select Quasi-identifiers :</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Quasi-identifiers are pieces of information that are not of themselves unique identifiers, but are sufficiently well correlated with an entity that they can be combined with other quasi-identifiers to create a unique identifier. So we generalize them as part of K-anonymization.
				`}
			>
				<Select
					multiple
					required={true}
					name={`${values.data_type}.quasi_identifiers`}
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

export default QuasiIdentifierSelector;

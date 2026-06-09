import { Select } from "mui-rff";
import { MenuItem, Box, Chip } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";
import { getAvailableColumnsForGeneralization } from "@/utils/getAvailableColumns";
import "./SKALD.scss";

const QuasiIdentifierSelector = () => {
	const values = useContext(FormValuesContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const columnTypes = useSelector(getDatasetColumnTypes);

	const options = getAvailableColumnsForGeneralization(
		datasetColumns,
		values,
		values.data_type,
		columnTypes
	);

	return (
		<>
			<InfoIconContainer
				label="Quasi-identifiers"
				tooltipText={`
					Quasi-identifiers are pieces of information that are not of themselves unique identifiers, but are sufficiently well correlated with an entity that they can be combined with other quasi-identifiers to create a unique identifier. So we generalize them as part of K-anonymization.
				`}
			>
				<Select
					multiple
					required={true}
					name={`${values.data_type}.quasi_identifiers`}
					margin="dense"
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

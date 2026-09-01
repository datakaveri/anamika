import { Select } from "mui-rff";
import { MenuItem, Box, Chip } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { TECHNIQUE_INFO } from "@/components/pages/KAnonymization/techniqueInfo";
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
				tooltipText={TECHNIQUE_INFO.quasi_identifiers}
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

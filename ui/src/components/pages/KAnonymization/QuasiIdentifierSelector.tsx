import { Select } from "mui-rff";
import { MenuItem, Box, Chip, FormLabel } from "@mui/material";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import {
	MEDICAL_GENERALIZATION_OPTIONS,
	SPATIO_TEMPORAL_GENERALIZATION_OPTIONS,
	CHUNKING_MEDICAL_QUASI_IDENTIFIERS,
} from "./constants";

interface QuasiIdentifierSelectorProps {
	isChunkingSelected: boolean;
}

const QuasiIdentifierSelector = ({ isChunkingSelected }: QuasiIdentifierSelectorProps) => {
	const values = useContext(FormValuesContext);

	const getOptions = () => {
		if (values.data_type === "medical" && !isChunkingSelected) {
			return MEDICAL_GENERALIZATION_OPTIONS;
		}
		if (values.data_type === "spatioTemporal") {
			return SPATIO_TEMPORAL_GENERALIZATION_OPTIONS;
		}
		if (values.data_type === "medical" && isChunkingSelected) {
			return CHUNKING_MEDICAL_QUASI_IDENTIFIERS;
		}
		return [];
	};

	const options = getOptions();

	return (
		<>
			<FormLabel>Select Quasi-identifiers :</FormLabel>
			<InfoIconContainer
				tooltipText={`
					Quasi-identifiers are pieces of information that are not of themselves unique identifiers, but are sufficiently well correlated with an entity that they can be combined with other quasi-identifiers to create a unique identifier.So we generalize them as part of K-anonymization.
				`}
			>
				<Select
					multiple
					required={true}
					name={`${values.data_type}.${
						isChunkingSelected ? "quasi_identifiers" : "generalize"
					}`}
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

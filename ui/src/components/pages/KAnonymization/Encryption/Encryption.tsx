import { Box, Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import {
	medicalSuppressionDropdownOptions,
	spatioTemporalSuppressionDropdownOptions,
} from "@/constants/dropdownOptions";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "@/components/pages/index";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";

export const Encryption = () => {
	const values = useContext(FormValuesContext);
	const checkboxData: CheckboxData[] = [];

	values.data_type === "medical"
		? medicalSuppressionDropdownOptions.map((el) => {
				checkboxData.push({
					label: el,
					value: el,
				});
				return null;
			})
		: spatioTemporalSuppressionDropdownOptions.map((el) => {
				checkboxData.push({
					label: el,
					value: el,
				});
				return null;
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

/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { Select } from "mui-rff";
import { Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import { FormValuesContext } from "..";
import { useContext } from "react";
import Box from "@mui/material/Box";
import { medicalSuppressionDropdownOptions, spatioTemporalSuppressionDropdownOptions } from "@/constants/dropdownOptions";
import InfoIconContainer from "@/components/InfoIcon/InfoIconContainer";

const Pseudonymization = () => {
	const values = useContext(FormValuesContext);
	let pseudonymizationOptions: string[] = [];

	pseudonymizationOptions =
		values.medical && values.medical.suppress
			? medicalSuppressionDropdownOptions.filter(
					(option) => !values.medical.suppress.includes(option),
					// eslint-disable-next-line no-mixed-spaces-and-tabs
			  )
			: values.spatioTemporal && values.spatioTemporal.suppress
				? spatioTemporalSuppressionDropdownOptions.filter(
						(option) => !values.spatioTemporal.suppress.includes(option),
						// eslint-disable-next-line no-mixed-spaces-and-tabs

			  )
			: [];

	return (
		<div className="formComponent">
			<Typography variant="h5">Pseudonymization</Typography>
			<FormLabel>
				Which combination of two attributes should be replaced with a
				unique, irreversible identifier?
			</FormLabel>
			<InfoIconContainer
				tooltipText={`
						Pseudonymization is the process of replacing sensitive data with hashed or anonymized values, ensuring the data remains unlinkable to the original identities,generally sensitive columns are pseudonymized.
					`}
			>
				<Select
					multiple
					name={`${values.data_type}.pseudonymize`}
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
					{pseudonymizationOptions.map((el, index) => (
						<MenuItem value={el} key={index}>
							{el}
						</MenuItem>
					))}
				</Select>
			</InfoIconContainer>
		</div>
	);
};

export default Pseudonymization;

/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { Box, Chip, FormLabel, MenuItem, Typography } from "@mui/material";
import { medicalSuppressionDropdownOptions, spatioTemporalSuppressionDropdownOptions } from "@/constants/dropdownOptions";
import { CheckboxData, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import InfoIconContainer from "@/components/InfoIcon/InfoIconContainer";

export const Suppression = () => {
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
			<Typography variant="h5"> Attribute Suppression </Typography>
			<FormLabel>
				What attributes should be completely removed from the data?
			</FormLabel>
			<InfoIconContainer
				tooltipText={`
						The removal of an entire part of data (also referred to as “column” in databases and spreadsheets) in a dataset. This is the strongest type of anonymisation technique, because there is no way of recovering any information from such an attribute or this attribute maybe very sensitive.
					`}
			>
				<Select
					multiple
					name={`${values.data_type}.suppress`}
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

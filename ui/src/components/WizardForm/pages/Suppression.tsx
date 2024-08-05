// import { Field } from "react-final-form";
import { Box, CardHeader, Chip, MenuItem } from "@mui/material";
import {
	spatioTemporalDropdownOptions,
	suppressionDropdownOptions,
} from "../../../constants/dropdownOptions";
import { CheckboxData, Checkboxes, Select } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";

export const Suppression = () => {
	const values = useContext(FormValuesContext);
	const checkboxData: CheckboxData[] = [];

	if (values.data_type === "medical") {
		suppressionDropdownOptions.map((el) => {
			checkboxData.push({
				label: el,
				value: el,
			});
			return null;
		});
	} else if (values.data_type === "spatioTemporal") {
		spatioTemporalDropdownOptions.map((el) => {
			checkboxData.push({
				label: el,
				value: el,
			});
			return null;
		});
	}

	return (
		<>
			<CardHeader title={"Suppression"} />

			<div className="formComponent">
				<Select
					multiple
					name={`${values.data_type}.suppress`}
					label="What attributes should be completely removed from the data?"
					formControlProps={{ margin: "normal" }}
					renderValue={(selected) => (
						<Box
							sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}
						>
							{selected.map((value) => (
								<Chip key={value} label={value} />
							))}
						</Box>
					)}
				>
					{checkboxData.map((el, index) => (
						<MenuItem value={el.value} key={index}>
							{el.label}
						</MenuItem>
					))}
				</Select>
			</div>
		</>
	);
};

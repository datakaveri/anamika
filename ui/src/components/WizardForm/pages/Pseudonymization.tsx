/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import { Select } from "mui-rff";
import { Chip, MenuItem, Typography } from "@mui/material";
import { FormValuesContext } from "..";
import { useContext } from "react";
import Box from "@mui/material/Box";
import { suppressionDropdownOptions } from "@/constants/dropdownOptions";

const Pseudonymization = () => {
	const values = useContext(FormValuesContext);
	let pseudonymizationOptions: string[] = [];

	pseudonymizationOptions =
		values.medical && values.medical.suppress
			? suppressionDropdownOptions.filter(
					(option) => !values.medical.suppress.includes(option)
					// eslint-disable-next-line no-mixed-spaces-and-tabs
			  )
			: [];

	return (
		<div className="formComponent">
			<Typography variant="h5">Psuedonymization</Typography>
			<Select
				multiple
				name={`${values.data_type}.pseudonymize`}
				label="Which combination of two attributes should be replaced with a unique, irreversible identifier?"
				formControlProps={{ margin: "normal" }}
				renderValue={(selected) => (
					<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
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
		</div>
	);
};

export default Pseudonymization;

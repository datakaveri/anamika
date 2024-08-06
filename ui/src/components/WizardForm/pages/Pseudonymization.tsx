import { Select } from "mui-rff";
import { CardHeader, Chip, MenuItem } from "@mui/material";
import { FormValuesContext } from "..";
import { useContext } from "react";
import Box from "@mui/material/Box";

const Pseudonymization = () => {
	const values = useContext(FormValuesContext);
	let pseudonymizationOptions: string[] = [];

	if (values.data_type === "medical") {
		pseudonymizationOptions = ["Name", "Patient ID"];
	} else if (values.data_type === "spatioTemporal") {
		pseudonymizationOptions = ["license_plate", "trip_id"];
	}

	return (
		<>
			<CardHeader title={"Pseudonymization"} />

			<div className="formComponent">
				<Select
					multiple
					name={`${values.data_type}.pseudonymize`}
					label="Which combination of two attributes should be replaced with a unique, irreversible identifier?"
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
					{pseudonymizationOptions.map((el, index) => (
						<MenuItem value={el} key={index}>
							{el}
						</MenuItem>
					))}
				</Select>
			</div>
		</>
	);
};

export default Pseudonymization;

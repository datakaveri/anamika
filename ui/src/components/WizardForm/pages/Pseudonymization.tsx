import { Field } from "react-final-form";
import { dropdownOptions } from "../../../constants/dropdownOptions";
import { useContext } from "react";
import { FormValuesContext } from "..";
import { Select } from "mui-rff";
import { MenuItem } from "@mui/material";

const Pseudonymization = () => {
	const values: any = useContext(FormValuesContext);
	return (
		<>
			<div>
				<label>Pseudonymization</label>
			</div>

			<Select
				name="pseudonymization"
				label="Select a column"
				formControlProps={{ margin: "normal" }}
			>
				{values.suppression
					? dropdownOptions
							.filter((el) => !values.suppression.includes(el))
							.map((el, index) => (
								<MenuItem value={el} key={index}>
									{el}
								</MenuItem>
							))
					: dropdownOptions.map((el, index) => (
							<MenuItem value={el} key={index}>
								{el}
							</MenuItem>
					  ))}
			</Select>
		</>
	);
};

export default Pseudonymization;

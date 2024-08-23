import { Select } from "mui-rff";
import { TextField } from "mui-rff";
import { CardHeader, MenuItem } from "@mui/material";
import "./styles.scss";
import { useContext } from "react";
import { FormValuesContext } from "..";
import Summary from "./Summary";

const Generalization = () => {
	const values = useContext(FormValuesContext);

	return (
		<>
			<CardHeader title={"K-Anonymised Release"} />

			<div className="formComponent">
				<Select
					required={true}
					label="Which attribute should be grouped into bins?"
					name={`${values.data_type}.generalize`}
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value={"Age"} key={1}>
						Age
					</MenuItem>
				</Select>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="At least how many users should be in each group after generalization?"
						name={`${values.data_type}.k_anonymize.k`}
						type="number"
					/>
				</div>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="What is the smallest value allowed in a generalized bin?"
						name={`${values.data_type}.k_anonymize.min_bin_value`}
						type="number"
					/>
				</div>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="What is the largest value allowed in a generalized bin?"
						name={`${values.data_type}.k_anonymize.max_bin_value`}
						type="number"
					/>
				</div>
			</div>

			<Summary />
		</>
	);
};

export default Generalization;

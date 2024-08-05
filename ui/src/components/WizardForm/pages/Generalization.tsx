import { Select } from "mui-rff";
import { TextField } from "mui-rff";
import { CardHeader, MenuItem } from "@mui/material";
import "./styles.scss";
import { useContext } from "react";
import { FormValuesContext } from "..";

const Generalization = () => {
	const values = useContext(FormValuesContext);

	return (
		<>
			<CardHeader title={"K-Anonymised Release"} />

			<div className="formComponent">
				<Select
					required={true}
					label="Generalize"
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
						label="K value"
						name={`${values.data_type}.k_anonymize.k`}
						type="number"
					/>
				</div>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Min bin value"
						name={`${values.data_type}.k_anonymize.min_bin_value`}
						type="number"
					/>
				</div>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Max bin value"
						name={`${values.data_type}.k_anonymize.max_bin_value`}
						type="number"
					/>
				</div>
			</div>
		</>
	);
};

export default Generalization;

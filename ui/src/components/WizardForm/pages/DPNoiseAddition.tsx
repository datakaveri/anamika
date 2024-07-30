import { CardHeader, MenuItem } from "@mui/material";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import "./styles.scss";

const DPNoiseAddition = () => {
	const values = useContext(FormValuesContext);

	return (
		<>
			<CardHeader title={"Differentially Private Release"} />

			<div className="formComponent">
				<Select
					required={true}
					label="Across which attribute do you want to group?"
					name={`${values.data_type}.differential_privacy.dp_aggregate_attribute`}
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value={"PIN Code"} key={1}>
						PIN Code
					</MenuItem>
					<MenuItem value={"Gender"} key={2}>
						Gender
					</MenuItem>
				</Select>

				<Select
					required={true}
					label="Which attribute do you want to compute it for?"
					name={`${values.data_type}.differential_privacy.dp_output_attribute`}
					formControlProps={{ margin: "normal" }}
				>
					{/* {values[`${values.data_type}`].differential_privacy */}
					.dp_aggregate_attribute === "PIN Code" ? (
					<MenuItem value={"Test Result"} key={1}>
						Test Result
					</MenuItem>
					{/* ) : null} */}
					{/* {values[`${values.data_type}`].differential_privacy */}
					.dp_aggregate_attribute === "Gender" ? (
					<MenuItem value={"Days to Negative"} key={1}>
						Days to Negative
					</MenuItem>
					{/* ) : null} */}
				</Select>

				<Select
					required={true}
					label="Which statistic do you want to compute for DP?"
					name={`${values.data_type}.differential_privacy.dp_query`}
					formControlProps={{ margin: "normal" }}
				>
					{/* {values[`${values.data_type}`].differential_privacy
						.dp_aggregate_attribute === "PIN Code" ? ( */}
					<MenuItem value="histogram" key={1}>
						Histogram
					</MenuItem>
					{/* ) : null} */}
					{/* {values[`${values.data_type}`]
						.differential_privacydp_aggregate_attribute ===
					"Gender" ? ( */}
					<MenuItem value="mean" key={1}>
						Mean
					</MenuItem>
					{/* ) : null} */}
				</Select>

				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Epsilon Value [0.001-100]"
						className="finalFormInput"
						name={`${values.data_type}.differential_privacy.dp_epsilon_step`}
						type="number"
					/>
				</div>
			</div>
		</>
	);
};

export default DPNoiseAddition;

import { CardHeader, MenuItem } from "@mui/material";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import "./styles.scss";
import SpatioTemporalGeneralization from "./SpatioTemporalGeneralization";

const DPNoiseAddition = () => {
	const values = useContext(FormValuesContext);

	return (
		<>
			<CardHeader title={"Differentially Private Release"} />

			{values.data_type === "spatioTemporal" ? (
				<SpatioTemporalGeneralization />
			) : null}
			<div className="formComponent">
				{values.data_type === "spatioTemporal" ? (
					<Select
						required={true}
						label="Across which attribute do you want to group?"
						name={`${values.data_type}.differential_privacy.dp_aggregate_attribute`}
						formControlProps={{ margin: "normal" }}
					>
						<MenuItem value={"HAT"} key={1}>
							HAT
						</MenuItem>
						<MenuItem value={"Date"} key={2}>
							Date
						</MenuItem>
						<MenuItem value={"License Plate"} key={3}>
							License Plate
						</MenuItem>
					</Select>
				) : (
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
				)}
				<Select
					required={true}
					label="Which attribute do you want to compute it for?"
					name={`${values.data_type}.differential_privacy.dp_output_attribute`}
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value={"Test Result"} key={1}>
						Test Result
					</MenuItem>

					<MenuItem value={"Time to Negative"} key={1}>
						Time to Negative
					</MenuItem>
				</Select>
				<Select
					required={true}
					label="Which statistic do you want to compute for DP?"
					name={`${values.data_type}.differential_privacy.dp_query`}
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value="histogram" key={1}>
						Histogram
					</MenuItem>
					<MenuItem value="mean" key={1}>
						Mean
					</MenuItem>
				</Select>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Epsilon Value [0.001-100]"
						className="finalFormInput"
						name={`${values.data_type}.differential_privacy.dp_epsilon`}
						type="number"
					/>
				</div>
				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Epsilon Step"
						className="finalFormInput"
						name={`${values.data_type}.differential_privacy.dp_epsilon_step`}
						type="number"
					/>
				</div>
				{values.data_type === "spatioTemporal" ? (
					<>
						<div className="kMuiInputContainer">
							<TextField
								required={true}
								label="dp_query_value_threshold"
								className="finalFormInput"
								name={`${values.data_type}.differential_privacy.dp_query_value_threshold`}
								type="number"
							/>
						</div>
						<div className="kMuiInputContainer">
							<TextField
								required={true}
								label="global_max_value"
								className="finalFormInput"
								name={`${values.data_type}.differential_privacy.global_max_value`}
								type="number"
							/>
						</div>
						<div className="kMuiInputContainer">
							<TextField
								required={true}
								label="global_min_value"
								className="finalFormInput"
								name={`${values.data_type}.differential_privacy.global_min_value`}
								type="number"
							/>
						</div>
					</>
				) : (
					<>
						<div className="kMuiInputContainer">
							<TextField
								required={true}
								label="Epsilon Value [0.001-100]"
								className="finalFormInput"
								name={`${values.data_type}.differential_privacy.dp_epsilon_step`}
								type="number"
							/>
						</div>
						<div className="kMuiInputContainer">
							<TextField
								required={true}
								label="Epsilon Value [0.001-100]"
								className="finalFormInput"
								name={`${values.data_type}.differential_privacy.dp_epsilon_step`}
								type="number"
							/>
						</div>
					</>
				)}
			</div>
		</>
	);
};

export default DPNoiseAddition;

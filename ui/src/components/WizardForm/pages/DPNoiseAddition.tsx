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
					label="Which statistic do you want to compute for DP?"
					name="dp_query"
					formControlProps={{ margin: "normal" }}
				>
					<MenuItem value="histogram" key={1}>
						Histogram
					</MenuItem>
					<MenuItem value="mean" key={2}>
						Mean
					</MenuItem>
				</Select>
				<Select
					required={true}
					label="Which attribute do you want to compute it for?"
					name="dp_output_attribute"
					formControlProps={{ margin: "normal" }}
				>
					{values.dp_query === "histogram" ? (
						<MenuItem value={"Test Result"} key={1}>
							Test Result
						</MenuItem>
					) : null}
					{values.dp_query === "mean" ? (
						<MenuItem value={"Time to Negative"} key={1}>
							Time to Negative
						</MenuItem>
					) : null}
				</Select>

				<Select
					required={true}
					label="Across which attribute do you want to group?"
					name="dp_aggregate_attribute"
					formControlProps={{ margin: "normal" }}
				>
					{values.dp_query === "histogram" ? (
						<MenuItem value={"PIN Code"} key={1}>
							PIN Code
						</MenuItem>
					) : null}
					{values.dp_query === "mean" ? (
						<MenuItem value={"Gender"} key={1}>
							Gender
						</MenuItem>
					) : null}
				</Select>

				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Epsilon Step for values from [0,10]"
						className="finalFormInput"
						name="dp_epsilon_step"
						type="number"
					/>
				</div>
			</div>
		</>
	);
};

export default DPNoiseAddition;

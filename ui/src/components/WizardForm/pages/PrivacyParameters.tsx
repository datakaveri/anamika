import { CardHeader, MenuItem, Chip, Box, Typography } from "@mui/material";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import "./styles.scss";
import Summary from "./Summary";

const PrivacyParameters = () => {
	const values = useContext(FormValuesContext);
	const dpAggregateAttribute =
		values?.[`${values.data_type}`]?.differential_privacy
			?.dp_aggregate_attribute;

	const intervals = [
		0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100,
	];

	return (
		<>
			<CardHeader title={"Select Privacy Parameters"} />

			<div className="formComponent">
				<Typography variant="h5">Primary Parameters</Typography>

				<div className="kMuiInputContainer">
					<Select
						required={true}
						label="Choose Privacy Loss Budget (ε)"
						className="finalFormInput"
						name={`${values.data_type}.differential_privacy.dp_epsilon`}
						formControlProps={{ margin: "normal" }}
					>
						{intervals.map((interval, index) => (
							<MenuItem value={interval} key={index}>
								{interval}
							</MenuItem>
						))}
					</Select>
				</div>

				<Typography variant="h5">Secondary Parameters</Typography>
				<div className="kMuiInputContainer">
					<TextField
						defaultValue={50}
						required={true}
						label="Minimum number of users per HAT"
						className="finalFormInput"
						name={`${values.data_type}.spatial_generalize.filter_event_occurences`}
						type="number"
					/>
				</div>

				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="First value of Timeslot"
						className="finalFormInput"
						name={`${values.data_type}.temporal_generalize.start_time`}
						type="number"
						defaultValue="45"
						inputProps={{
							min: "0",
							max: "23",
						}}
					/>
				</div>

				<div className="kMuiInputContainer">
					<TextField
						required={true}
						label="Last value of Timeslot"
						className="finalFormInput"
						name={`${values.data_type}.temporal_generalize.end_time`}
						type="number"
					/>
				</div>
			</div>

            <Summary />

		</>
	);
};

export default PrivacyParameters;
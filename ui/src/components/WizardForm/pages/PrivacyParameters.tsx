import { CardHeader, MenuItem, Chip, Box, Typography } from "@mui/material";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import "./styles.scss";

const PrivacyParameters = () => {
	const values = useContext(FormValuesContext);
	const dpAggregateAttribute =
		values?.[`${values.data_type}`]?.differential_privacy
			?.dp_aggregate_attribute;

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
                name={`${values.data_type}.differential_privacy.dp_epsilon_step`}
                formControlProps={{ margin: "normal" }}
            >
                <MenuItem value={0.01} key={0}>
                    0.01
                </MenuItem>
                <MenuItem value={0.02} key={1}>
                    0.02
                </MenuItem>
                <MenuItem value={0.05} key={2}>
                    0.05
                </MenuItem>
                <MenuItem value={0.1} key={3}>
                    0.1
                </MenuItem>
                <MenuItem value={0.2} key={4}>
                    0.2
                </MenuItem>
                <MenuItem value={0.5} key={5}>
                    0.5
                </MenuItem>
                <MenuItem value={0.01} key={6}>
                    0.01
                </MenuItem>
                <MenuItem value={0.02} key={7}>
                    0.02
                </MenuItem>
                <MenuItem value={0.05} key={8}>
                    0.05
                </MenuItem>
                <MenuItem value={1} key={9}>
                    1
                </MenuItem>
                <MenuItem value={2} key={10}>
                    2
                </MenuItem>
                <MenuItem value={5} key={11}>
                    5
                </MenuItem>
                <MenuItem value={10} key={12}>
                    10
                </MenuItem>
                <MenuItem value={20} key={13}>
                    20
                </MenuItem>
                <MenuItem value={50} key={14}>
                    50
                </MenuItem>
                <MenuItem value={100} key={15}>
                    100
                </MenuItem>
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
						type="number"/>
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
                            max: "23"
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
		</>
	);
};

export default PrivacyParameters;

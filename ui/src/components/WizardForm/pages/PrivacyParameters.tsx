/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { CardHeader, FormLabel, MenuItem, Typography } from "@mui/material";
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormValuesContext } from "..";
import "./styles.scss";
import Summary from "./Summary";
import InfoIconContainer from "@/components/InfoIcon/InfoIconContainer";

const PrivacyParameters = () => {
	const values = useContext(FormValuesContext);

	const intervals = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];

	return (
		<>
			<CardHeader title={"Select Privacy Parameters"} />

			<div className="formComponent">
				<Typography variant="h5">Primary Parameters</Typography>

				<div className="kMuiInputContainer">
					<FormLabel>Choose Privacy Loss Budget (ε)</FormLabel>
					<InfoIconContainer
						tooltipText={`
						Select a value of ε. Smaller ε = stronger privacy (more noise) and vice-versa
					`}
					>
						<Select
							required={true}
							className="finalFormInput"
							name={`${values?.data_type}.differential_privacy.dp_epsilon`}
							formControlProps={{ margin: "normal" }}
						>
							{intervals.map((interval, index) => (
								<MenuItem value={interval} key={index}>
									{interval}
								</MenuItem>
							))}
						</Select>
					</InfoIconContainer>
				</div>
				{values.data_type === "spatioTemporal" && (
					<>
						<Typography variant="h5">
							Secondary Parameters
						</Typography>
						<div className="kMuiInputContainer">
							<FormLabel>
								Minimum number of users per HAT
							</FormLabel>
							<InfoIconContainer
								tooltipText={`
							Set a filter for minimum no. of users per HAT. All HATs with fewer users than the set value will be discarded
						`}
							>
								<TextField
									defaultValue={50}
									required={true}
									className="finalFormInput"
									name={`${values?.data_type}.spatial_generalize.filter_event_occurences`}
									type="number"
								/>
							</InfoIconContainer>
						</div>

						<div className="kMuiInputContainer">
							<FormLabel>First value of Timeslot</FormLabel>
							<InfoIconContainer
								tooltipText={`
							Filter the timeslots by hour
						`}
							>
								<TextField
									required={true}
									className="finalFormInput"
									name={`${values?.data_type}.temporal_generalize.start_time`}
									type="number"
								/>
							</InfoIconContainer>
						</div>

						<div className="kMuiInputContainer">
							<FormLabel>Last value of Timeslot</FormLabel>
							<InfoIconContainer
								tooltipText={`
							Filter the timeslots by hour
						`}
							>
								<TextField
									required={true}
									className="finalFormInput"
									name={`${values?.data_type}.temporal_generalize.end_time`}
									type="number"
								/>
							</InfoIconContainer>
						</div>
					</>
				)}
			</div>

			<Summary />
		</>
	);
};

export default PrivacyParameters;

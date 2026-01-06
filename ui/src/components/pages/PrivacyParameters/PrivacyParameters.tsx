/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { CardHeader, FormLabel, MenuItem, Typography } from "@mui/material";
import { Select } from "mui-rff";
import { useContext } from "react";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import "../styles.scss";
import Summary from "@/components/pages/Summary/Summary";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";

const PrivacyParameters = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);

	const intervals = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];

	const handleMinUsersChange = (_event, value: any) => {
		form.change(
			`${values.data_type}.spatial_generalize.filter_event_occurences`,
			value,
		);
	};

	const handleFirstValueChange = (_event, value: any) => {
		form.change(
			`${values.data_type}.temporal_generalize.start_time`,
			value,
		);
	};

	const handleLastValueChange = (_event, value: any) => {
		form.change(`${values.data_type}.temporal_generalize.end_time`, value);
	};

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
						<div className="kMuiInputContainer customNumberInput">
							<FormLabel>
								Minimum number of users per HAT
							</FormLabel>
							<InfoIconContainer
								tooltipText={`
							Set a filter for minimum no. of users per HAT. All HATs with fewer users than the set value will be discarded
						`}
							>
								{" "}
								<div className="customNumberInput">
									<NumberInput
										componentName="{`${values?.data_type}.spatial_generalize.filter_event_occurences`}"
										min={1}
										max={100}
										value={
											values?.[`${values.data_type}`]
												?.spatial_generalize
												?.filter_event_occurences
										}
										onChange={handleMinUsersChange}
									/>
								</div>
								{/* <TextField
									defaultValue={50}
									required={true}
									className="finalFormInput"
									name={`${values?.data_type}.spatial_generalize.filter_event_occurences`}
									type="number"
								/> */}
							</InfoIconContainer>
						</div>

						<div className="kMuiInputContainer">
							<FormLabel>First value of Timeslot</FormLabel>
							<InfoIconContainer
								tooltipText={`
							Filter the timeslots by hour
						`}
							>
								<div className="customNumberInput">
									<NumberInput
										componentName="{`${values?.data_type}.temporal_generalize.start_time`}"
										min={0}
										max={24}
										value={
											values?.[`${values.data_type}`]
												?.temporal_generalize
												?.start_time ?? 5
										}
										onChange={handleFirstValueChange}
									/>
								</div>
								{/* // <TextField
								// 	required={true}
								// 	className="finalFormInput"
								// 	name={`${values?.data_type}.temporal_generalize.start_time`}
								// 	type="number"
								// /> */}
							</InfoIconContainer>
						</div>

						<div className="kMuiInputContainer">
							<FormLabel>Last value of Timeslot</FormLabel>
							<InfoIconContainer
								tooltipText={`
							Filter the timeslots by hour
						`}
							>
								<div className="customNumberInput">
									<NumberInput
										componentName={`${values?.data_type}.temporal_generalize.end_time`}
										min={0}
										max={24}
										value={
											values?.[`${values.data_type}`]
												?.temporal_generalize
												?.end_time ?? 20
										}
										onChange={handleLastValueChange}
									/>
								</div>
								{/* <TextField
									required={true}
									className="finalFormInput"
									name={`${values?.data_type}.temporal_generalize.end_time`}
									type="number"
								/> */}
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

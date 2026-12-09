
import { Select, TextField } from "mui-rff";
import { useContext } from "react";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { Box, MenuItem, CardHeader, Button, FormLabel } from "@mui/material";
import "@/components/pages/styles.scss";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import {
	decrement,
	increment,
	incrementByAmount,
} from "@/store/counter/counterSlice";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { useDispatch } from "react-redux";
import ReplayIcon from "@mui/icons-material/Replay";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";

const QueryParameters = () => {
	const values = useContext(FormValuesContext);
	const timeIntervals: number[] = [15, 30, 60];
	const handleInfoClick = () => {
		window.open(
			"https://docs.kepler.gl/docs/user-guides/c-types-of-layers/j-h3",
			"_blank",
		);
	};
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);

	const handleH3ResolutionChange = (_event, value: any) => {
		form.change(
			`${values.data_type}.spatial_generalize.h3_resolution`,
			value,
		);
	};

	return (
		<>
			<CardHeader title={"DP Query Parameters"} />

			<Box
				className="formComponent"
				sx={{ "& > *": { marginBottom: "16px" } }}
			>
				{/* Medical Data */}
				{values.data_type === "medical" && (
					<>
						<FormLabel>Choose the type of aggregation</FormLabel>
						<InfoIconContainer
							tooltipText={`
								There are 2 supported queries:
								The count of sensitive attribute events that meet a certain criteria (threshold)
								The mean of sensitive attribute values
							`}
						>
							<Select
								required={true}
								name={`${values.data_type}.differential_privacy.dp_query`}
								formControlProps={{ margin: "normal" }}
							>
								<MenuItem value="count" key={1}>
									Histogram
								</MenuItem>
								<MenuItem value="mean" key={2}>
									Mean
								</MenuItem>
							</Select>
						</InfoIconContainer>
						<FormLabel>
							Choose the attribute to be aggregated
						</FormLabel>
						<Select
							required={true}
							name={`${values.data_type}.differential_privacy.dp_output_attribute`}
							formControlProps={{ margin: "normal" }}
						>
							{values?.[`${values.data_type}`]
								?.differential_privacy?.dp_query === "count" ? (
								<MenuItem value={"Test Result"} key={1}>
									Test Result
								</MenuItem>
							) : values?.[`${values.data_type}`]
									?.differential_privacy?.dp_query ===
							  "mean" ? (
								<MenuItem value={"Days To Negative"} key={2}>
									Days To Negative
								</MenuItem>
							) : (
								<MenuItem disabled>
									No Options Available
								</MenuItem>
							)}
						</Select>

						{(values?.[`${values.data_type}`]?.differential_privacy
							?.dp_output_attribute === "Test Result" ||
							values?.[`${values.data_type}`]
								?.differential_privacy?.dp_output_attribute ===
								"Days To Negative") && (
							<>
								<FormLabel>
									Value of{" "}
									{
										values?.[`${values.data_type}`]
											?.differential_privacy
											?.dp_output_attribute
									}
								</FormLabel>
								<InfoIconContainer
									tooltipText={`
										
									`}
								>
									<Select
										required={true}
										name={`${values.data_type}.differential_privacy.dp_selected_output`}
										type="number"
									>
										<MenuItem value={"Positive"} key={1}>
											Positive
										</MenuItem>
										<MenuItem value={"Negative"} key={2}>
											Negative
										</MenuItem>
									</Select>
								</InfoIconContainer>
							</>
						)}

						<FormLabel>Choose the Binning Strategy:</FormLabel>
						<InfoIconContainer
							tooltipText={`Text
						`}
						>
							<Select
								required={true}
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
						</InfoIconContainer>
					</>
				)}

				{/* Spatio-Temporal Data */}
				{values.data_type === "spatioTemporal" && (
					<>
						<FormLabel>
							Choose the attribute to be aggregated
						</FormLabel>
						<Select
							required={true}
							name={`${values.data_type}.differential_privacy.dp_output_attribute`}
							formControlProps={{ margin: "normal" }}
						>
							<MenuItem value={"speed"} key={1}>
								Speed
							</MenuItem>
						</Select>

						<FormLabel>Choose the type of aggregation</FormLabel>
						<InfoIconContainer
							tooltipText={`
								There are 2 supported queries:
								The count of sensitive attribute events that meet a certain criteria (threshold)
								The mean of sensitive attribute values
							`}
						>
							<Select
								required={true}
								name={`${values.data_type}.differential_privacy.dp_query`}
								formControlProps={{ margin: "normal" }}
							>
								<MenuItem value="count" key={1}>
									Count Above Threshold
								</MenuItem>
								<MenuItem value="mean" key={2}>
									Mean
								</MenuItem>
							</Select>
						</InfoIconContainer>

						{values?.[`${values.data_type}`]?.differential_privacy
							?.dp_query === "count" && (
							<>
								<FormLabel>Set count threshold</FormLabel>
								<InfoIconContainer
									tooltipText={`
									The threshold value of sensitive attribute above which the events will be counted for the count query		
								`}
								>
									<TextField
										required={true}
										name={`${values.data_type}.differential_privacy.dp_query_value_threshold`}
										type="number"
									/>
								</InfoIconContainer>
							</>
						)}

						<FormLabel>Choose the Binning Strategy:</FormLabel>
						<InfoIconContainer
							tooltipText={`
							HAT refers to a combination of a spatial and temporal generalization.
							H3 is part of a library developed by Uber used to abstract location coordinates to hexagons with unique identifiers.
							Timeslot refers to a generalization of a timestamp, where all events in a particular timeslot are aggregated. 
							HAT is effectively a view into a slice of space and time, allowing the user to evaluate a particular hexagon at a particular timeslot.
						`}
						>
							<Select
								required={true}
								name={`${values.data_type}.spatial_generalize.filter_attribute_by`}
								formControlProps={{ margin: "normal" }}
							>
								<MenuItem value={"h"} key={1}>
									H3 and Timeslot (HAT)
								</MenuItem>
							</Select>
						</InfoIconContainer>

						<FormLabel>Choose Spatial Resolution:</FormLabel>
						<InfoIconContainer
							tooltipText={`
								Choose the effective area of the spatial region. Recommended value between 7-9
							`}
						>
							<div className="customNumberInput">
								<NumberInput
									componentName={`${values.data_type}.spatial_generalize.h3_resolution`}
									min={1}
									max={15}
									value={
										values?.[`${values.data_type}`]
											?.spatial_generalize
											?.h3_resolution ?? 7
									}
									onChange={handleH3ResolutionChange}
								/>
							</div>

							{/* <TextField
								required={true}
								name={`${values.data_type}.spatial_generalize.h3_resolution`}
								type="number"
								InputLabelProps={{
									style: { fontSize: 20 },
								}}
							/> */}
							<Button
								variant="outlined"
								onClick={handleInfoClick}
								sx={{
									ml: 3,
									padding: 0,
									marginLeft: "20px",
									display: "flex",
									flexDirection: "column",
									textTransform: "none",
									borderRadius: "50px",
								}}
							>
								More Info
							</Button>
						</InfoIconContainer>

						<FormLabel>Choose Temporal Resolution:</FormLabel>
						<InfoIconContainer
							tooltipText={`
								Choose the resolution of the timeslot.
							`}
						>
							<Select
								required={true}
								name={`${values.data_type}.temporal_generalize.timeslot_resolution`}
								formControlProps={{ margin: "normal" }}
							>
								{timeIntervals.map((timeInterval, index) => (
									<MenuItem value={timeInterval} key={index}>
										{timeInterval} min
									</MenuItem>
								))}
							</Select>
						</InfoIconContainer>
					</>
				)}

				<div className="buttons">
					<CustomButton
						startIcon={<ArrowBackIcon />}
						onClick={() => {
							dispatch(decrement());
						}}
					>
						Previous
					</CustomButton>

					<CustomButton
						startIcon={<ReplayIcon />}
						onClick={() => {
							form.reset();
							dispatch(incrementByAmount(2));
						}}
						color="#c77d00"
					>
						Reset
					</CustomButton>

					<CustomButton
						onClick={() => {
							dispatch(increment());
						}}
						endIcon={<ArrowForwardIcon />}
					>
						Next
					</CustomButton>
				</div>
			</Box>
		</>
	);
};

export default QueryParameters;

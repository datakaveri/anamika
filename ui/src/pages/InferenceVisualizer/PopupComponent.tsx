/* eslint-disable @typescript-eslint/ban-ts-comment */
/* eslint-disable @typescript-eslint/no-explicit-any */
//

import { Box, Tab, Tabs, Typography } from "@mui/material";
import {
	Dispatch,
	SetStateAction,
	SyntheticEvent,
	useContext,
	useEffect,
	useState,
} from "react";
import { Popup } from "react-map-gl";
import { CustomTabPanel } from "./CustomTabPanel";
import { getRunInference } from "@/store/getInference/getInferenceSlice";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { getTimestampMarks } from "@/utils/getMarks";
import { convertTimeToHM } from "@/utils/reformat";
//import LaplacianGraph from "@/components/WizardForm/pages/InferenceVisualizer/spatioTemporal/mean/LaplacianGraph";
//import LaplacianforCount from "@/components/WizardForm/pages/InferenceVisualizer/spatioTemporal/mean/LaplacianforCount";
import { FormValuesContext } from ".";
import TimeSeriesPopupComponent from "./TimeSeriesPopupComponent";

interface Props {
	popupInfo: any;
	setPopupInfo: Dispatch<SetStateAction<null>>;
	timeValue: number;
}

function a11yProps(index: number) {
	return {
		id: `simple-tab-${index}`,
		"aria-controls": `simple-tabpanel-${index}`,
	};
}

const PopupView = ({ popupInfo, setPopupInfo, timeValue }: Props) => {
	const [value, setValue] = useState(0);

	const getInferenceResponse = useSelector(getRunInference);

	const epsilon = useSelector(
		(state: RootState) => state.epsilonSlider.value,
	);
	const [_meanAbsoluteError, setMeanAbsoluteError] = useState(1);

	const formValues = useContext(FormValuesContext);

	// eslint-disable-next-line react-hooks/exhaustive-deps
	const marks =
		formValues["spatioTemporal"]["differential_privacy"]["dp_query"] ===
		"mean"
			? getTimestampMarks(getInferenceResponse.epsilon_vs_error_per_hat)
			: [];

	const handleChange = (_event: SyntheticEvent, newValue: number) => {
		setValue(newValue);
	};

	useEffect(() => {
		// Determine the precision of epsilonKey based on its value
		let epsilonKey;
		if (epsilon < 0.1) {
			epsilonKey = epsilon.toFixed(2).toString(); // Use .toFixed(2) for small formValues
		} else {
			epsilonKey = epsilon.toFixed(1).toString(); // Use .toFixed(1) for larger formValues
		}

		if (
			formValues["spatioTemporal"]["differential_privacy"]["dp_query"] ===
			"mean"
		) {
			const bValue =
				getInferenceResponse.epsilon_vs_error_per_hat[
					`${convertTimeToHM(
						marks.find((mark) => mark.value === timeValue)?.mark,
					)} ${popupInfo.feature.properties.h3Index}`
				][epsilonKey];
			setMeanAbsoluteError(bValue);
		}
	}, [
		epsilon,
		getInferenceResponse.epsilon_vs_error_per_hat,
		marks,
		popupInfo,
		timeValue,
		formValues,
	]);
	return (
		<Popup
			style={{
				height: "auto",
			}}
			anchor="left"
			// ? Positioning pop-up to the right
			longitude={+popupInfo.y}
			latitude={+popupInfo.x}
			onClose={() => setPopupInfo(null)}
		>
			<Box
				sx={{
					borderBottom: 1,
					borderColor: "Background",
					width: "400px",
				}}
			>
				<Typography variant="caption">{popupInfo.name}</Typography>
				<Tabs
					value={value}
					onChange={handleChange}
					aria-label="basic tabs example"
				>
					<Tab label="Values" {...a11yProps(0)} />
					<Tab label="Chart" {...a11yProps(1)} />
				</Tabs>
				<CustomTabPanel value={value} index={0}>
					<>
						<Typography variant="body2">
							Noisy{" "}
							{
								formValues["spatioTemporal"][
									"differential_privacy"
								]["dp_query"]
							}{" "}
							of speed:{" "}
							{Number(
								popupInfo.feature.properties["noisy_output"],
							).toFixed(3)}
						</Typography>

						<Typography variant="body2">
							{
								formValues["spatioTemporal"][
									"differential_privacy"
								]["dp_query"]
							}{" "}
							of speed:{" "}
							{Number(
								popupInfo.feature.properties["query_output"],
							).toFixed(3)}{" "}
						</Typography>

						<Typography variant="body2">
							Epsilon:{" "}
							{
								formValues[formValues.data_type]
									.differential_privacy.dp_epsilon
							}
						</Typography>

						{/* LaplacianGraph and LaplacianforCount components are commented out */}
						{formValues["spatioTemporal"]["differential_privacy"][
							"dp_query"
						] === "mean" && (
							<div>
								{/* <LaplacianGraph
									meanSpeed={Number(
										popupInfo.feature.properties[
											"query_output"
										],
									)}
									meanAbsoluteError={_meanAbsoluteError}
								/> */}
							</div>
						)}
						{formValues["spatioTemporal"]["differential_privacy"][
							"dp_query"
						] === "count" && (
							<div>
								{/* <LaplacianforCount
									count={Number(
										popupInfo.feature.properties[
											"query_output"
										],
									)}
								/> */}
							</div>
						)}
					</>
				</CustomTabPanel>
				{formValues["spatioTemporal"]["differential_privacy"][
					"dp_query"
				] === "mean" && (
					<CustomTabPanel value={value} index={1}>
						<TimeSeriesPopupComponent
							data={
								getInferenceResponse.epsilon_vs_error_per_hat[
									`${convertTimeToHM(
										marks.find(
											(mark) => mark.value === timeValue,
										)?.mark,
									)} ${popupInfo.feature.properties.h3Index}`
								]
							}
						/>
					</CustomTabPanel>
				)}
			</Box>
		</Popup>
	);
};

export default PopupView;

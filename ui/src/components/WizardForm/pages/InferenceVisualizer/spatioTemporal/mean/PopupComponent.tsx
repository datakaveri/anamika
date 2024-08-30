import { Box, Tab, Tabs, Typography } from "@mui/material";
import { Dispatch, SetStateAction, SyntheticEvent, useState, useEffect, useContext } from "react";
import { Popup } from "react-map-gl";
import { CustomTabPanel } from "../../components/CustomTabPanel";
import TimeSeriesPopupComponent from "../mean/TimeSeriesPopupComponent";
import { useSelector } from "react-redux";
import { convertTimeToHM } from "../../utils/reformat";
import { getTimestampMarks } from "../../utils/getMarks";
import { getPipelineResponse } from "@/store/pipeline/pipelineSlice";
import LaplacianGraph from "./LaplacianGraph";
import { FormValuesContext } from "@/components/WizardForm";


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
	const formValues = useContext(FormValuesContext);
	const [value, setValue] = useState(0);
	const [epsilon, setEpsilon] = useState(0.01);
    const [meanAbsoluteError, setMeanAbsoluteError] = useState(1); // Initial value for b


	const pipelineResponse = useSelector(getPipelineResponse);

	const marks = getTimestampMarks(pipelineResponse.epsilon_vs_error_per_hat);

	useEffect(() => {
		// Determine the precision of epsilonKey based on its value
		let epsilonKey;
		if (epsilon < 0.1) {
			epsilonKey = epsilon.toFixed(2).toString();  // Use .toFixed(2) for small values
		} else {
			epsilonKey = epsilon.toFixed(1).toString();  // Use .toFixed(1) for larger values
		}
	
		const bValue = pipelineResponse.epsilon_vs_error_per_hat[
			`${convertTimeToHM(marks.find(mark => mark.value === timeValue)?.mark)} ${popupInfo.feature.properties.h3Index}`
		][epsilonKey]; 
				setMeanAbsoluteError(bValue);
	}, [epsilon, pipelineResponse, marks, popupInfo, timeValue]);
	

	const handleChange = (event: SyntheticEvent, newValue: number) => {
		setValue(newValue);
	};

	const handleEpsilonChange = (event: Event, newValue: number | number[]) => {
		const selectedEpsilon = newValue as number;
		setEpsilon(selectedEpsilon);
		
		// Determine the precision based on the epsilon value
		let epsilonKey;
		if (selectedEpsilon < 0.1) {
			epsilonKey = selectedEpsilon.toFixed(2).toString();  // Use .toFixed(2) for very small values
		} else {
			epsilonKey = selectedEpsilon.toFixed(1).toString();  // Use .toFixed(1) for larger values
		}
	
		const bValue = pipelineResponse.epsilon_vs_error_per_hat[
			`${convertTimeToHM(marks.find(mark => mark.value === timeValue)?.mark)} ${popupInfo.feature.properties.h3Index}`
		][epsilonKey]; // Use the conditionally formatted key
	
		setMeanAbsoluteError(bValue);
		console.log(epsilonKey);
	};
	
	//console.log(meanAbsoluteError);
	console.log(pipelineResponse.epsilon_vs_error_per_hat);
	//console.log("pipelineResponse:", pipelineResponse);




	return (
		<Popup
			style={{
				height: "400px",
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
							Noisy mean of speed:{" "}
							{Number(
								popupInfo.feature.properties["noisy_output"]
							).toFixed(3)}
						</Typography>
						<Typography variant="body2">
							Mean of speed:{" "}
							{Number(
								popupInfo.feature.properties["query_output"]
							).toFixed(3)}{" "}
						</Typography>
						<LaplacianGraph
                        meanSpeed={Number(popupInfo.feature.properties["query_output"])}
                        meanAbsoluteError={meanAbsoluteError} // Pass the calculated b value
                        epsilon={epsilon}
                        onEpsilonChange={handleEpsilonChange}
                    />
					</>
				</CustomTabPanel>
				<CustomTabPanel value={value} index={1}>
					<TimeSeriesPopupComponent
						data={
							pipelineResponse.epsilon_vs_error_per_hat[
								`${convertTimeToHM(
									marks.find(
										(mark) => mark.value === timeValue
									)?.mark
								)} ${popupInfo.feature.properties.h3Index}`
							]
						}
					/>
				</CustomTabPanel>
			</Box>
		</Popup>
	);
};

export default PopupView;


import { Box, Tab, Tabs, Typography } from "@mui/material";
import { Dispatch, SetStateAction, SyntheticEvent, useState } from "react";
import { Popup } from "react-map-gl";
import { CustomTabPanel } from "../../components/CustomTabPanel";
import TimeSeriesPopupComponent from "../mean/TimeSeriesPopupComponent";
import { useSelector } from "react-redux";
import { convertTimeToHM } from "../../utils/reformat";
import { getTimestampMarks } from "../../utils/getMarks";
import { getPipelineResponse } from "@/store/pipeline/pipelineSlice";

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

	const pipelineResponse = useSelector(getPipelineResponse);

	const marks = getTimestampMarks(pipelineResponse.epsilon_vs_error_per_hat);

	const handleChange = (event: SyntheticEvent, newValue: number) => {
		setValue(newValue);
	};

	console.log(popupInfo);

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

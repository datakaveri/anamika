import { Grid, Slider } from "@mui/material";

import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { setTimeValue } from "../../store/timeSlider/timeSliderSlice";
import { getPipelineResponse } from "../../store/pipeline/pipelineSlice";

const TimeSliderComponent = () => {
	const dispatch = useDispatch();
	const timeValue = useSelector((state: RootState) => state.timeSlider.value);

	const pipelineResponse = useSelector(getPipelineResponse);

	const min: number = 0;
	const max: number = pipelineResponse.data.length - 1;

	const handleSliderChange = (_event: any, newValue: any) => {
		dispatch(setTimeValue(newValue));
	};

	return (
		<div>
			<Grid container spacing={2}>
				<Grid item xs={3} />
				<Grid item xs={6}>
					<Slider
						onChange={handleSliderChange}
						value={timeValue}
						min={min}
						max={max}
					/>
				</Grid>
				<Grid item xs={3} />
			</Grid>
		</div>
	);
};

export default TimeSliderComponent;

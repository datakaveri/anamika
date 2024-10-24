import { Grid, Slider, Typography } from "@mui/material";

interface TimeSliderProps {
	timeValue: number;
	marks: { value: number; mark: string }[];
	onChange: (event: any, newValue: number) => void;
}

const TimeSlider = ({ timeValue, marks, onChange }: TimeSliderProps) => {
	const min = 0;
	const max = marks.length - 1;

	return (
		<Grid container spacing={2}>
			<Grid item xs={1} />
			<Grid item xs={10}>
				<Slider
					value={timeValue}
					marks={marks}
					min={min}
					max={max}
					onChange={onChange}
				/>
			</Grid>
			<Grid item xs={1}>
				<Typography variant="caption">
					{marks
						.find((mark) => mark.value === timeValue)
						?.mark.toString()}
				</Typography>
			</Grid>
		</Grid>
	);
};

export default TimeSlider;

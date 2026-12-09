import { useDispatch, useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { setEpsilonValue } from "@/store/epsilonSlider/epsilonSliderSlice";
import { Typography, Slider } from "@mui/material";

const EpsilonSlider: React.FC = () => {
	const epsilonValue = useSelector(
		(state: RootState) => state.epsilonSlider.value,
	);
	const dispatch = useDispatch();

	function log10(x: number): number {
		return Math.log10(x);
	}

	function pow10(x: number): number {
		return Math.pow(10, x);
	}

	function valueLabelFormat(value: number): string {
		return value.toFixed(3);
	}

	const epsilonMarks = [
		0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20,
		50, 100,
	].map((mark) => ({
		value: log10(mark),
		label: mark >= 1 ? String(mark) : mark.toString(),
	}));

	const handleEpsilonChange = (_: Event, newValue: number | number[]) => {
		const selectedEpsilon = pow10(newValue as number);
		dispatch(setEpsilonValue(selectedEpsilon));
	};


	return (
		<>
			<Typography
				variant="h5"
				style={{ textAlign: "left", marginLeft: "10%" }}
			>
				Epsilon
			</Typography>
			<div
				style={{
					display: "flex",
					justifyContent: "center",
					margin: "auto",
					width: "90%",
				}}
			>
				<Slider
					value={log10(epsilonValue)}
					min={log10(0.001)}
					max={log10(100)}
					step={null}
					marks={epsilonMarks}
					scale={pow10}
					valueLabelFormat={(value) => valueLabelFormat(value)}
					onChange={handleEpsilonChange}
					valueLabelDisplay="auto"
					sx={{
						"& .MuiSlider-markLabel": {
							fontSize: "0.68rem",
							transform: "translateX(-50%) translateY(12px)",
						},
					}}
				/>
			</div>
		</>
	);
};

export default EpsilonSlider;

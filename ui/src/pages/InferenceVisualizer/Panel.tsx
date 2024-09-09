import MapboxComponent from "./MapboxComponent";
import { Grid } from "@mui/material";
import { useSelector } from "react-redux";
import { getRunInferenceStatus } from "@/store/getInference/getInferenceSlice";
import TimeSeriesComponent from "./TimeSeriesComponent";

const Panel = () => {
	const getInferenceStatus = useSelector(getRunInferenceStatus);

	return (
		getInferenceStatus === "succeeded" && (
			<Grid container spacing={2} justifyContent="center">
				<Grid item xs={12} md={6}>
					<MapboxComponent />
				</Grid>
				<Grid item xs={12} md={6}>
					<TimeSeriesComponent />
				</Grid>
			</Grid>
		)
	);
};

export default Panel;

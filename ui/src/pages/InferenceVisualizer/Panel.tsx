import MapboxComponent from "./MapboxComponent";
import { Grid } from "@mui/material";
import TimeSeriesComponent from "./TimeSeriesComponent";
import { useSelector } from "react-redux";
import {
	getRunInference,
	getRunInferenceStatus,
} from "@/store/getInference/getInferenceSlice";
import KAnonmymisedEChart from "./KAnonmymisedEChart";
import { DataTable } from "./DataTable";

const Panel = () => {
	const getInferenceStatus = useSelector(getRunInferenceStatus);
	const getInferenceResponse = useSelector(getRunInference);

	return (
		// getInferenceStatus === "succeeded" && (
		// 	<Grid container spacing={2} justifyContent="center">
		// 		{getInferenceResponse.epsVsMaePerHat && (
		// 			<Grid item xs={12} md={6}>
		// 				<MapboxComponent />
		// 			</Grid>
		// 		)}
		// 		<Grid item xs={12} md={6}>
		// 			<TimeSeriesComponent />
		// 		</Grid>
		// 	</Grid>
		// )
		<Grid container spacing={2} justifyContent="center">
			<Grid item xs={12} md={6}>
				<DataTable />
			</Grid>
			<Grid item xs={12} md={6}>
				<KAnonmymisedEChart />
			</Grid>
		</Grid>
	);
};

export default Panel;

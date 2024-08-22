import MapboxComponent from "./MapboxComponent";
import { Grid } from "@mui/material";
import TimeSeriesComponent from "./TimeSeriesComponent";
import { useSelector } from "react-redux";

import {
	getPipelineResponse,
	getPipelineStatus,
} from "@/store/pipeline/pipelineSlice";
import { DataTable } from "./DataTable";
import KAnonmymisedEChart from "./KAnonmymisedEChart";

const Panel = () => {
	const pipelineStatus = useSelector(getPipelineStatus);
	const pipelineResponse = useSelector(getPipelineResponse);

	return (
		// pipelineStatus === "succeeded" && (
		// 	<Grid container spacing={2} justifyContent="center">
		// 		{pipelineResponse.epsVsMaePerHat && (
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

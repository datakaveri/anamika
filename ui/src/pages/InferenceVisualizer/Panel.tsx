import MapboxComponent from "./MapboxComponent";
import { Grid } from "@mui/material";
import TimeSeriesComponent from "./TimeSeriesComponent";

const Panel = () => {
	return (
		<Grid container spacing={2}>
			<Grid item xs={12} md={6}>
				<MapboxComponent />
			</Grid>
			<Grid item xs={12} md={6}>
				{/* <TimeSeriesComponent /> */}
			</Grid>
		</Grid>
	);
};

export default Panel;

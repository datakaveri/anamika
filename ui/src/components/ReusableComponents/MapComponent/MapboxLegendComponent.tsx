import { Typography } from "@mui/material";
import "./styles.scss";
import { mapboxStops } from "./getLayerProps";

const MapboxLegendComponent = () => {
	return (
		<div className="kMapboxLegendComponent">
			<Typography variant="body2">Legend (in units)</Typography>
			<ul>
				{mapboxStops.map((stop, index) => (
					<div key={index} className="kMapboxLegendList">
						<div
							className="kMapboxLegendColorBox"
							style={{
								backgroundColor: stop[1].toString(),
							}}
						/>
						<Typography variant="caption">{stop[0]}</Typography>
					</div>
				))}
			</ul>
		</div>
	);
};

export default MapboxLegendComponent;

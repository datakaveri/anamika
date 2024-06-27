import data from "@/assets/PipelineOutput/testOutput_spatioDP_count.json";
import { MAPBOX_API_KEY, MAPBOX_STYLE } from "@/environments/environments";
import "mapbox-gl/dist/mapbox-gl.css";
import Map, { Layer, Source } from "react-map-gl";
import geojson2h3 from "geojson2h3";
import { getLayerProps } from "./getLayerProps";

const MapboxComponent = () => {
	const h3Indexes: string[] = [];
	const timeSlots: number[] = [];
	const indexes = Object.keys(data.HAT);

	indexes.map((index) => {
		timeSlots.push(data.HAT[index].split(" ")[0]);
		h3Indexes.push(data.HAT[index].split(" ")[1]);
	});

	// ? Removing duplicates
	const uniqueIndexes = [...new Set(h3Indexes)];
	const uniqueIndexes2 = [
		...new Set(indexes.map((index) => data.HAT[index])),
	];

	const distinctLicensePlates = [
		...new Set(indexes.map((index) => data.license_plate[index])),
	];

	const uniqueTimeslots = [...new Set(timeSlots)];

	// ? Converting H3 to GeoJson
	const feature = geojson2h3.h3SetToFeature(uniqueIndexes);

	const dict: {} = {};

	indexes.map((index) => {
		dict[data.license_plate[index]] = {
			h3Index: data.HAT[index].split(" ")[1],
		};
	});

	console.log(dict);

	return (
		<div>
			<Map
				mapboxAccessToken={MAPBOX_API_KEY}
				initialViewState={{
					latitude: 21.174908190298602,
					longitude: 72.83096827770231,
					zoom: 11,
					bearing: 0,
					pitch: 0,
				}}
				mapStyle={MAPBOX_STYLE}
				style={{
					width: "50%",
					height: "80vh",
					margin: 0,
					padding: 0,
				}}
			>
				<Source id="h3Index" type="geojson" data={feature}>
					<Layer id="h3Index" {...getLayerProps()} />
				</Source>
			</Map>
		</div>
	);
};

export default MapboxComponent;

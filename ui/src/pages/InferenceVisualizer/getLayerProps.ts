import { LayerProps } from "react-map-gl";

export const mapboxStops = [
	[0, "#d50000"],
	[10, "#d5513d"],
	[20, "#d4a179"],
	[30, "#d4f2b6"],
];

export const getLayerProps = () => {
	const layerStyle: LayerProps = {
		type: "fill",
		source: "h3IndexData",
		layout: {},
		paint: {
			"fill-color": {
				property: "noisy_output",
				stops: mapboxStops as [number, string][],
			},
			"fill-opacity": 0.5,
			"fill-outline-color": "black",
		},
	};

	return layerStyle;
};

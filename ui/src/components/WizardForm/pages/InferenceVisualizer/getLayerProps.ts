import { LayerProps } from "react-map-gl";

export const getLayerProps = () => {
	const layerStyle: LayerProps = {
		type: "fill",
		source: "h3IndexData",
		layout: {},
		paint: {
			// "fill-color": {
			// 	property: "noisy_output",
			// 	stops: [
			// 		[0, "red"],
			// 		[10, "orange"],
			// 		[20, "yellow"],
			// 		[30, "green"],
			// 		[40, "blue"],
			// 		[50, "indigo"],
			// 		[60, "violet"],
			// 	],
			// },
			"fill-color": "red",
			"fill-opacity": 0.5,
			"fill-outline-color": "black",
		},
	};

	return layerStyle;
};

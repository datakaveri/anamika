import { LayerProps } from "react-map-gl";

export const getLayerProps = () => {
	const layerStyle: LayerProps = {
		type: "fill",
		source: "my_data",
		layout: {},
		paint: {
			"fill-color": "red",
			"fill-opacity": 0.5,
		},
	};

	return layerStyle;
};

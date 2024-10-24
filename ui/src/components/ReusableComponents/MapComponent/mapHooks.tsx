import { useState, useCallback } from "react";
import { MapLayerMouseEvent, MapRef } from "react-map-gl";
import { cellToLatLng } from "h3-js";

export const useHoverInteraction = (
	mapRef: React.MutableRefObject<MapRef | undefined>,
) => {
	const [hoverInfo, setHoverInfo] = useState(null);

	const handleClick = useCallback(
		(event: MapLayerMouseEvent) => {
			const { features } = event;
			const hoveredFeature = features && features[0];
			const centroid =
				hoveredFeature?.properties &&
				cellToLatLng(hoveredFeature.properties.h3Index);

			if (centroid) {
				mapRef.current?.flyTo({
					zoom: 13,
					center: [centroid[1], centroid[0]],
					duration: 2000,
				});
				setHoverInfo({
					feature: hoveredFeature,
					x: centroid[0],
					y: centroid[1],
				});
			}
		},
		[mapRef, setHoverInfo],
	);

	return { hoverInfo, setHoverInfo, handleClick };
};

/* eslint-disable @typescript-eslint/ban-ts-comment */
/* eslint-disable @typescript-eslint/no-explicit-any */
//
import data from "@/assets/output.json";
import { MAPBOX_API_KEY, MAPBOX_STYLE } from "@/environments/environments";
import "mapbox-gl/dist/mapbox-gl.css";
import Map, { Layer, MapRef, Source } from "react-map-gl";
import geojson2h3 from "geojson2h3";
import { getLayerProps } from "./getLayerProps";
import { MutableRefObject, useCallback, useRef, useState } from "react";
import { Slider } from "@mui/material";
import { cellToLatLng } from "h3-js";
import MapResetButton from "./MapResetButton";
import { onResetCallback } from "./onResetCallback";
import PopupView from "./PopupComponent";
import { reformat } from "./reformat";

interface Coordinate {
	longitude: number;
	latitude: number;
}
const MapboxComponent = () => {
	const [timeValue, setTimeValue] = useState(9);
	const h3Indexes: string[] = [];
	const h3Indexes_new: string[] = [];

	const data_new = reformat();

	const [hoverInfo, setHoverInfo] = useState(null);
	const mapRef: MutableRefObject<MapRef | undefined> = useRef<MapRef>();

	const handleSliderChange = (_event: any, newValue: any) => {
		setTimeValue(newValue);
	};

	const onSelectCity = useCallback(({ longitude, latitude }: Coordinate) => {
		mapRef.current?.flyTo({
			zoom: 13,
			center: [longitude, latitude],
			duration: 2000,
		});
	}, []);

	const onClick = useCallback(
		(event: { originalEvent?: any; features?: any }) => {
			const { features } = event;

			const hoveredFeature = features && features[0];
			const centroid = cellToLatLng(hoveredFeature.properties.h3Index);

			onSelectCity({ latitude: centroid[0], longitude: centroid[1] });
			event.originalEvent.stopPropagation();
			setHoverInfo(
				hoveredFeature
					? {
							feature: hoveredFeature,
							x: centroid[0],
							y: centroid[1],
					  }
					: null
			);
		},
		[]
	);

	data[timeValue].map((item, index) => {
		h3Indexes.push(item.hexId);
	});

	data_new[timeValue].map((item, index) => {
		h3Indexes_new.push(item.hexId);
	});

	const uniqueH3Indexes = new Set(h3Indexes);

	const feature = geojson2h3.h3SetToFeatureCollection(
		Array.from(uniqueH3Indexes),
		(h3Index) => {
			const propertiesData = data[timeValue].find(
				(element) => element.hexId === h3Index
			);

			return {
				h3Index: h3Index,
				query_output: propertiesData?.query_output,
				noisy_output: propertiesData?.noisy_output,
				color: "red",
			};
		}
	);

	const feature_new = geojson2h3.h3SetToFeatureCollection(
		h3Indexes_new,
		(h3Index) => {
			const propertiesData = data_new[timeValue].find(
				(element) => element.hexId === h3Index
			);

			return {
				h3Index: h3Index,
				epsilon: propertiesData.epsilon,
				values: propertiesData.values,
			};
		}
	);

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
				interactiveLayerIds={["h3IndexData"]}
				onClick={onClick}
				ref={mapRef}
			>
				<MapResetButton
					onReset={onResetCallback(mapRef, setHoverInfo)}
				/>
				<Source id="h3IndexData" type="geojson" data={feature_new}>
					<Layer id="h3IndexData" {...getLayerProps()} />
				</Source>

				{hoverInfo && (
					<PopupView
						popupInfo={hoverInfo}
						setPopupInfo={setHoverInfo}
					/>
				)}
			</Map>
			<Slider
				onChange={handleSliderChange}
				value={timeValue}
				min={9}
				max={20}
			/>
		</div>
	);
};

export default MapboxComponent;

import { MutableRefObject, useRef, useState, useContext } from "react";
import Map, { MapRef, Source, Layer } from "react-map-gl";
import { MAPBOX_API_KEY, MAPBOX_STYLE } from "@/environments/environments";
import { transformData } from "@/utils/reformat";
import { getLayerProps } from "@/components/ReusableComponents/MapComponent/getLayerProps";
import { getTimestampMarks } from "@/utils/getMarks";
import { FormValuesContext } from "@/components/pages";
import { useHoverInteraction } from "@/components/ReusableComponents/MapComponent/mapHooks";
import MapResetButton from "@/components/ReusableComponents/MapComponent/MapResetButton";
import MapboxLegendComponent from "@/components/ReusableComponents/MapComponent/MapboxLegendComponent";
import PopupView from "@/components/ReusableComponents/MapComponent/PopupComponent/PopupComponent";
import TimeSlider from "@/components/ReusableComponents/MapComponent/TimeSlider";
import "mapbox-gl/dist/mapbox-gl.css";
import { getPipelineResponse } from "@/store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";

interface MapboxComponentProps {
	data: any;
}

const MapboxComponent = ({ data }: MapboxComponentProps) => {
	const mapRef: MutableRefObject<MapRef | undefined> = useRef<MapRef>();
	const values = useContext(FormValuesContext);
	const pipelineResponse = useSelector(getPipelineResponse);
	console.log(pipelineResponse);

	const marks = getTimestampMarks(data);
	const [timeValue, setTimeValue] = useState(0);

	const { hoverInfo, setHoverInfo, handleClick } =
		useHoverInteraction(mapRef);

	const handleSliderChange = (_event: any, newValue: number) => {
		setTimeValue(newValue);
	};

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
				interactiveLayerIds={["h3IndexData"]}
				onClick={handleClick}
				ref={mapRef}
				style={{ margin: "5px", width: "100%", height: "70vh" }}
			>
				<MapResetButton onReset={() => setHoverInfo(null)} />
				<MapboxLegendComponent />
				<Source
					id="h3IndexData"
					type="geojson"
					data={transformData(
						data,
						timeValue,
						values?.spatioTemporal?.differential_privacy?.dp_query,
					)}
				>
					<Layer id="h3IndexData" {...getLayerProps()} />
				</Source>
				{hoverInfo && (
					<PopupView
						timeValue={timeValue}
						popupInfo={hoverInfo}
						setPopupInfo={setHoverInfo}
					/>
				)}
			</Map>
			{hoverInfo === null && (
				<TimeSlider
					timeValue={timeValue}
					marks={marks}
					onChange={handleSliderChange}
				/>
			)}
		</div>
	);
};

export default MapboxComponent;

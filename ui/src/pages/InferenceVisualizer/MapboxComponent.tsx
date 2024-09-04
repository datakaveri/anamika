/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import Map, { Layer, MapRef, Source } from "react-map-gl";
import { MutableRefObject, useCallback, useRef, useState } from "react";
import { MAPBOX_API_KEY, MAPBOX_STYLE } from "@/environments/environments";
import { Slider } from "@mui/material";
import { useSelector } from "react-redux";
import { getRunInference } from "@/store/getInference/getInferenceSlice";
import { transformData } from "./reformat";
import { getLayerProps } from "./getLayerProps";
import { getLimits } from "./getLimits";
import { cellToLatLng } from "h3-js";
import MapResetButton from "./MapResetButton";
import { onResetCallback } from "./onResetCallback";
import PopupView from "./PopupComponent";

interface Coordinate {
  longitude: number;
  latitude: number;
}

const MapboxComponent = () => {
  const mapRef: MutableRefObject<MapRef | undefined> = useRef<MapRef>();

  const [hoverInfo, setHoverInfo] = useState(null);

  const getInferenceResponse = useSelector(getRunInference);

  const min = getLimits(getInferenceResponse.output)[0];
  const max = getLimits(getInferenceResponse.output)[1];

  const [timeValue, setTimeValue] = useState(min);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
    (event) => {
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
    [onSelectCity]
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
          margin: "5px",
          width: "100%",
          height: "70vh",
        }}
        interactiveLayerIds={["h3IndexData"]}
        onClick={onClick}
        ref={mapRef}
      >
        <MapResetButton onReset={onResetCallback(mapRef, setHoverInfo)} />
        <Source
          id="h3IndexData"
          type="geojson"
          data={transformData(getInferenceResponse.output, timeValue)}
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
        <Slider
          onChange={handleSliderChange}
          value={timeValue}
          min={min}
          max={max}
        />
      )}
    </div>
  );
};

export default MapboxComponent;

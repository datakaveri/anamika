/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import Map, {
  Layer,
  MapboxGeoJSONFeature,
  MapLayerMouseEvent,
  MapRef,
  Source,
} from "react-map-gl";
import {
  MutableRefObject,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";
import { MAPBOX_API_KEY, MAPBOX_STYLE } from "@/environments/environments";
import { Grid, Slider, Typography } from "@mui/material";
import { useSelector } from "react-redux";
import { transformData } from "../../utils/reformat";
import { getLayerProps } from "./getLayerProps";
import { cellToLatLng } from "h3-js";
import MapResetButton from "./MapResetButton";
import { onResetCallback } from "./onResetCallback";
import PopupView from "./PopupComponent";
import { getPipelineResponse } from "@/store/pipeline/pipelineSlice";
import { FormValuesContext } from "@/components/WizardForm";
import { getTimestampMarks } from "../../utils/getMarks";
import MapboxLegendComponent from "./MapboxLegendComponent";

interface Coordinate {
  longitude: number;
  latitude: number;
}

const MapboxComponent = () => {
  const mapRef: MutableRefObject<MapRef | undefined> = useRef<MapRef>();

  const [hoverInfo, setHoverInfo] = useState(null);

  const pipelineResponse = useSelector(getPipelineResponse);
  const values: any = useContext(FormValuesContext);

  const marks = getTimestampMarks(pipelineResponse.anonymised_output);

  const min = 0;
  const max = marks.length - 1;

  const [timeValue, setTimeValue] = useState(min);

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
    (event: MapLayerMouseEvent) => {
      const { features } = event;

      const hoveredFeature: MapboxGeoJSONFeature | undefined =
        features && features[0];
      const centroid =
        hoveredFeature?.properties &&
        cellToLatLng(hoveredFeature.properties.h3Index);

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
        <MapboxLegendComponent />
        <Source
          id="h3IndexData"
          type="geojson"
          data={transformData(
            pipelineResponse.anonymised_output,
            timeValue,
            values["spatioTemporal"]["differential_privacy"]["dp_query"]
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
        <Grid container spacing={2}>
          <Grid item xs={1} />

          <Grid item xs={10}>
            <Slider
              onChange={handleSliderChange}
              value={timeValue}
              marks={marks}
              min={min}
              max={max}
            />
          </Grid>

          <Grid item xs={1}>
            <Typography variant="caption">
              {marks.find((mark) => mark.value === timeValue)?.mark.toString()}
            </Typography>
          </Grid>
        </Grid>
      )}
    </div>
  );
};

export default MapboxComponent;

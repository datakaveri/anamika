/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/ban-ts-comment */
/* eslint-disable react-hooks/exhaustive-deps */
//@ts-nocheck

import { Box, Tab, Tabs, Typography } from "@mui/material";
import {
  Dispatch,
  SetStateAction,
  SyntheticEvent,
  useState,
  useEffect,
  useContext,
} from "react";
import { Popup } from "react-map-gl";
import { CustomTabPanel } from "../../components/CustomTabPanel";
import TimeSeriesPopupComponent from "../mean/TimeSeriesPopupComponent";
import { useSelector } from "react-redux";
import { convertTimeToHM } from "../../utils/reformat";
import { getTimestampMarks } from "../../utils/getMarks";
import { getPipelineResponse } from "@/store/pipeline/pipelineSlice";
import LaplacianGraph from "./LaplacianGraph";
import { FormValuesContext } from "@/components/WizardForm";
import { RootState } from "@/store/store";
import LaplacianforCount from "./LaplacianforCount";

interface Props {
  popupInfo: any;
  setPopupInfo: Dispatch<SetStateAction<null>>;
  timeValue: number;
}

function a11yProps(index: number) {
  return {
    id: `simple-tab-${index}`,
    "aria-controls": `simple-tabpanel-${index}`,
  };
}

const PopupView = ({ popupInfo, setPopupInfo, timeValue }: Props) => {
  const values = useContext(FormValuesContext);
  const [value, setValue] = useState(0);
  const epsilon = useSelector((state: RootState) => state.epsilonSlider.value);
  const [meanAbsoluteError, setMeanAbsoluteError] = useState(1);

  const pipelineResponse = useSelector(getPipelineResponse);
  const marks =
    values["spatioTemporal"]["differential_privacy"]["dp_query"] === "mean"
      ? getTimestampMarks(pipelineResponse.epsilon_vs_error_per_hat)
      : [];

  useEffect(() => {
    // Determine the precision of epsilonKey based on its value
    let epsilonKey;
    if (epsilon < 0.1) {
      epsilonKey = epsilon.toFixed(2).toString(); // Use .toFixed(2) for small values
    } else {
      epsilonKey = epsilon.toFixed(1).toString(); // Use .toFixed(1) for larger values
    }

    if (
      values["spatioTemporal"]["differential_privacy"]["dp_query"] === "mean"
    ) {
      const bValue =
        pipelineResponse.epsilon_vs_error_per_hat[
          `${convertTimeToHM(
            marks.find((mark) => mark.value === timeValue)?.mark
          )} ${popupInfo.feature.properties.h3Index}`
        ][epsilonKey];
      setMeanAbsoluteError(bValue);
    }
  }, [epsilon, pipelineResponse, marks, popupInfo, timeValue, values]);

  const handleChange = (event: SyntheticEvent, newValue: number) => {
    setValue(newValue);
  };

  return (
    <Popup
      style={{
        height: "auto",
      }}
      anchor="left"
      // ? Positioning pop-up to the right
      longitude={+popupInfo.y}
      latitude={+popupInfo.x}
      onClose={() => setPopupInfo(null)}
    >
      <Box
        sx={{
          borderBottom: 1,
          borderColor: "Background",
          width: "400px",
        }}
      >
        <Typography variant="caption">{popupInfo.name}</Typography>
        <Tabs
          value={value}
          onChange={handleChange}
          aria-label="basic tabs example"
        >
          <Tab label="Values" {...a11yProps(0)} />
          {values["spatioTemporal"]["differential_privacy"]["dp_query"] ===
            "mean" && <Tab label="Chart" {...a11yProps(1)} />}
        </Tabs>
        <CustomTabPanel value={value} index={0}>
          <>
           
            <Typography variant="body2">
              Noisy{" "}
              {values["spatioTemporal"]["differential_privacy"]["dp_query"]} of
              speed:{" "}
              {Number(popupInfo.feature.properties["noisy_output"]).toFixed(3)}
            </Typography>

              <Typography variant="body2">
                {values["spatioTemporal"]["differential_privacy"]["dp_query"]}{" "}
                of speed:{" "}
                {Number(popupInfo.feature.properties["query_output"]).toFixed(
                  3
                )}{" "}
              </Typography>

            <Typography variant="body2">
              Epsilon:{" "}
              {values[values.data_type].differential_privacy.dp_epsilon}
            </Typography>

            {values["spatioTemporal"]["differential_privacy"]["dp_query"] ===
              "mean" && (
              <LaplacianGraph
                meanSpeed={Number(popupInfo.feature.properties["query_output"])}
                meanAbsoluteError={meanAbsoluteError} // Pass the calculated b value
              />
            )}
            {values["spatioTemporal"]["differential_privacy"]["dp_query"] ===
              "count" && (
              <LaplacianforCount
                count={Number(popupInfo.feature.properties["query_output"])}
              />
            )}
          </>
        </CustomTabPanel>
        {values["spatioTemporal"]["differential_privacy"]["dp_query"] ===
          "mean" && (
          <CustomTabPanel value={value} index={1}>
            <TimeSeriesPopupComponent
              data={
                pipelineResponse.epsilon_vs_error_per_hat[
                  `${convertTimeToHM(
                    marks.find((mark) => mark.value === timeValue)?.mark
                  )} ${popupInfo.feature.properties.h3Index}`
                ]
              }
            />
          </CustomTabPanel>
        )}
      </Box>
    </Popup>
  );
};

export default PopupView;

/* eslint-disable @typescript-eslint/ban-ts-comment */
/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck

import { Box, Tab, Tabs, Typography } from "@mui/material";
import {
  Dispatch,
  SetStateAction,
  SyntheticEvent,
  useContext,
  useState,
} from "react";
import { Popup } from "react-map-gl";
import { CustomTabPanel } from "./CustomTabPanel";
import TimeSeriesPopupComponent from "./TimeSeriesPopupComponent";
import { getRunInference } from "@/store/getInference/getInferenceSlice";
import { useSelector } from "react-redux";
import { FormValuesContext } from "@/components/WizardForm";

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
  const [value, setValue] = useState(0);

  const getInferenceResponse = useSelector(getRunInference);
  const values = useContext(FormValuesContext);

  const handleChange = (_event: SyntheticEvent, newValue: number) => {
    setValue(newValue);
  };

  

  return (
    <Popup
      style={{
        height: "400px",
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
          <Tab label="Chart" {...a11yProps(1)} />
        </Tabs>
        <CustomTabPanel value={value} index={0}>
          <>
            <Typography variant="body2">
              Noisy output: {popupInfo.feature.properties.noisy_output}
            </Typography>
            <Typography variant="body2">
              Query output: {popupInfo.feature.properties.query_output}{" "}
            </Typography>
            <Typography variant="body2">
              Epsilon:
              {values.spatioTemporal.differential_privacy.dp_epsilon}
            </Typography>
          </>
        </CustomTabPanel>
        <CustomTabPanel value={value} index={1}>
          <TimeSeriesPopupComponent
            data={
              getInferenceResponse.epsVsMaePerHat[
                `${timeValue} ${popupInfo.feature.properties.h3Index}`
              ]
            }
          />
        </CustomTabPanel>
      </Box>
    </Popup>
  );
};

export default PopupView;

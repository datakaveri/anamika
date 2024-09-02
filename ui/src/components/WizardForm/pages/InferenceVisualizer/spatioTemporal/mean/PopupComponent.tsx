import { Box, Tab, Tabs, Typography } from "@mui/material";
import { Dispatch, SetStateAction, SyntheticEvent, useState, useEffect, useContext } from "react";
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
  const formValues = useContext(FormValuesContext);
  const [value, setValue] = useState(0);
  const epsilon = useSelector((state: RootState) => state.epsilonSlider.value);
  const [meanAbsoluteError, setMeanAbsoluteError] = useState(1);








  const pipelineResponse = useSelector(getPipelineResponse);




  const marks = getTimestampMarks(pipelineResponse.epsilon_vs_error_per_hat);




  useEffect(() => {
      let epsilonKey;
      if (epsilon < 0.1) {
          epsilonKey = epsilon.toFixed(2).toString();
      } else {
          epsilonKey = epsilon.toFixed(1).toString();
      }
       const bValue = pipelineResponse.epsilon_vs_error_per_hat[
          `${convertTimeToHM(marks.find(mark => mark.value === timeValue)?.mark)} ${popupInfo.feature.properties.h3Index}`
      ][epsilonKey];
              setMeanAbsoluteError(bValue);
  }, [epsilon, pipelineResponse, marks, popupInfo, timeValue]);




  const handleChange = (event: SyntheticEvent, newValue: number) => {
      setValue(newValue);
  };


  return (
      <Popup
          style={{
              height: "475px",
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
                          Noisy mean of speed:{" "}
                          {Number(
                              popupInfo.feature.properties["noisy_output"]
                          ).toFixed(3)}
                      </Typography>
                      <Typography variant="body2">
                          Mean of speed:{" "}
                          {Number(
                              popupInfo.feature.properties["query_output"]
                          ).toFixed(3)}{" "}
                      </Typography>
                      <Typography variant="body2">
                           Epsilon: {formValues[formValues.data_type].differential_privacy.dp_epsilon}
                       </Typography>


                      <LaplacianGraph
                      meanSpeed={Number(popupInfo.feature.properties["query_output"])}
                      meanAbsoluteError={meanAbsoluteError} // Pass the calculated b value
                  />
                  </>
              </CustomTabPanel>
              <CustomTabPanel value={value} index={1}>
                  <TimeSeriesPopupComponent
                      data={
                          pipelineResponse.epsilon_vs_error_per_hat[
                              `${convertTimeToHM(
                                  marks.find(
                                      (mark) => mark.value === timeValue
                                  )?.mark
                              )} ${popupInfo.feature.properties.h3Index}`
                          ]
                      }
                  />
              </CustomTabPanel>
          </Box>
      </Popup>
  );
};








export default PopupView;
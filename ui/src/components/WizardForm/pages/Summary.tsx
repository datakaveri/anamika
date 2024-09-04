/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import { Button, Typography } from "@mui/material";
import InputValues from "../InputValues/InputValues";
import { FormValuesContext } from "..";
import { useContext, useEffect } from "react";
import { convertStringsToNumbers } from "@/utils/convertStringsToNumbers";
import { deepMerge } from "@/utils/deepMerge";
import { useDispatch } from "react-redux";
import { runPipeline, updateFormValues } from "@/store/pipeline/pipelineSlice";
import { incrementByAmount } from "@/store/counter/counterSlice";
import {runTeePipeline} from "@/store/teePipeline/teePipelineSlice"


const Summary = () => {
  const values = useContext(FormValuesContext);

  const initialValues = {
    spatioTemporal: {
      spatial_generalize: {
        spatial_attribute: "location.coordinates",
        filter_attribute: "license_plate",
        filter_attribute_by: ["HAT", "Date"],
      },
      temporal_generalize: {
        temporal_attribute: "observationDateTime",
      },
      differential_privacy: {
        dp_aggregate_attribute: ["HAT", "Date", "license_plate"],
        global_max_value: 65,
        global_min_value: 0,
        dp_epsilon_step: 0.1,
      },
    },
  };

  const finalOutput = convertStringsToNumbers(values);
  const mergedValues = deepMerge(finalOutput, initialValues);

  const dispatch = useDispatch();

  useEffect(() => {
    dispatch(updateFormValues(mergedValues));
  }, [dispatch, mergedValues]);

  return (
    <div className="formComponent">
      <Typography variant="h5">Summary</Typography>
      {values.operations.includes("dp") ? (
        <InputValues values={mergedValues} />
      ) : values.operations.includes("k_anonymize") ? (
        <InputValues values={finalOutput} />
      ) : null}

			<div className="buttons">
				<Button
					variant="contained"
					color="primary"
					disableElevation
					onClick={() => {
						dispatch(incrementByAmount(7));
						dispatch(runPipeline(mergedValues));
					}}
				>
					Run
				</Button>
				<Button
					variant="contained"
					color="primary"
					disableElevation
					onClick={() => {
						dispatch(runTeePipeline(mergedValues));
					}}
				>
					Run in TEE
				</Button>
			</div>
		</div>
	);

};

export default Summary;

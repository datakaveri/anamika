/* eslint-disable no-mixed-spaces-and-tabs */
import { Button, Typography } from "@mui/material";
import InputValues from "../InputValues/InputValues";
import { FormValuesContext } from "..";
import { useContext, useEffect } from "react";
import { convertStringsToNumbers } from "@/utils/convertStringsToNumbers";
import { deepMerge } from "@/utils/deepMerge";
import { useDispatch, useSelector } from "react-redux";
import { runPipeline, updateFormValues } from "@/store/pipeline/pipelineSlice";
import { incrementByAmount } from "@/store/counter/counterSlice";
import {
	getPipelineStatus,
	runTeePipeline,
} from "@/store/teePipeline/teePipelineSlice";
import FullScreenLoader from "@/components/FullScreenLoader/FullScreenLoader";
import { suppressionDropdownOptions } from "@/constants/dropdownOptions";

const Summary = () => {
	const values = useContext(FormValuesContext);
	const pipelineStatus = useSelector(getPipelineStatus);

	let insensitiveColumnOptions = [];

	insensitiveColumnOptions =
		values.medical &&
		values.medical.suppress &&
		values.medical.pseudonymize &&
		values.medical.generalize
			? suppressionDropdownOptions.filter(
					(option) =>
						!values.medical.suppress.includes(option) &&
						!values.medical.pseudonymize.includes(option) &&
						!values.medical.generalize.includes(option)
			  )
			: [];

	const initialValues = values.operations.includes("dp")
		? {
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
						dp_aggregate_attribute: [
							"HAT",
							"Date",
							"license_plate",
						],
						global_max_value: 65,
						global_min_value: 0,
						dp_epsilon_step: 0.1,
					},
				},
		  }
		: {
				medical: {
					insensitive_columns: insensitiveColumnOptions,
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
			{pipelineStatus === "pending" && <FullScreenLoader />}
			<Typography variant="h5">Summary</Typography>
			{values.operations.includes("dp") ? (
				<InputValues values={mergedValues} />
			) : values.operations.includes("k_anonymize") ? (
				<InputValues values={mergedValues} />
			) : null}

			<div className="buttons">
				<Button
					variant="contained"
					color="primary"
					disableElevation
					onClick={() => {
						dispatch(incrementByAmount(7));
						if (values.operations.includes("dp")) {
							dispatch(runPipeline(mergedValues));
						} else if (values.operations.includes("k_anonymize")) {
							dispatch(runPipeline(mergedValues));
						}
					}}
				>
					Run
				</Button>
				<Button
					variant="contained"
					color="primary"
					disableElevation
					onClick={() => {
						localStorage.setItem(
							"formValues",
							JSON.stringify(mergedValues)
						);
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

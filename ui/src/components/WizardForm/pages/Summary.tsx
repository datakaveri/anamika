import { Button, CardHeader } from "@mui/material";
import InputValues from "../InputValues/InputValues";
import { FormValuesContext } from "..";
import { useContext, useEffect } from "react";
import { convertStringsToNumbers } from "@/utils/convertStringsToNumbers";
import { deepMerge } from "@/utils/deepMerge";
import { useDispatch, useSelector } from "react-redux";
import {
	getPipelineStatus,
	runPipeline,
	updateFormValues,
} from "@/store/pipeline/pipelineSlice";
import { incrementByAmount } from "@/store/counter/counterSlice";

const Summary = () => {
	const values = useContext(FormValuesContext);

	const initialValues = {
		spatioTemporal: {
			spatial_generalize: {
				spatial_attribute: "location.coordinates",
				filter_attribute: "license_plate",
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
	const pipelineStatus = useSelector(getPipelineStatus);

	useEffect(() => {
		dispatch(updateFormValues(mergedValues));
	}, [dispatch, mergedValues]);

	return (
		<>
			<CardHeader title="Summary" />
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
						/*dispatch(runPipeline(mergedValues));

						if (pipelineStatus === "succeeded") {
							dispatch(incrementByAmount(9));
						}*/
						// dispatch(incrementByAmount(9));
						dispatch(runPipeline(mergedValues));
					}}
				>
					Run
				</Button>
				<Button
					variant="contained"
					color="secondary"
					disableElevation
					disabled
				>
					Run in TEE
				</Button>
			</div>
		</>
	);
};

export default Summary;

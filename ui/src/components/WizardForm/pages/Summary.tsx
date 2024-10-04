/* eslint-disable no-mixed-spaces-and-tabs */
import { Typography } from "@mui/material";
import InputValues from "../InputValues/InputValues";
import { FormControlContext, FormValuesContext } from "..";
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
import { medicalSuppressionDropdownOptions, spatioTemporalSuppressionDropdownOptions } from "@/constants/dropdownOptions";
import CustomButton from "@/components/CustomButton/CustomButton";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ReplayIcon from "@mui/icons-material/Replay";

const Summary = () => {
	const values = useContext(FormValuesContext);
	const pipelineStatus = useSelector(getPipelineStatus);
	const form = useContext(FormControlContext);

	let insensitiveColumnOptions = [];

	if (values.data_type === "medical") {
		insensitiveColumnOptions =
			values.medical &&
			values.medical.suppress &&
			values.medical.pseudonymize &&
			values.medical.generalize
				? medicalSuppressionDropdownOptions.filter(
						(option) =>
							!values.medical.suppress.includes(option) &&
							!values.medical.pseudonymize.includes(option) &&
							!values.medical.generalize.includes(option)
				  )
				: [];
	} else if (values.data_type === "spatioTemporal") {
		insensitiveColumnOptions =
			values.spatioTemporal &&
			values.spatioTemporal.suppress &&
			values.spatioTemporal.pseudonymize &&
			values.spatioTemporal.generalize
				? spatioTemporalSuppressionDropdownOptions.filter(
						(option) =>
							!values.spatioTemporal.suppress.includes(option) &&
							!values.spatioTemporal.pseudonymize.includes(option) &&
							!values.spatioTemporal.generalize.includes(option)
				  )
				: [];
	} else {
		insensitiveColumnOptions = [];
	}

	const initialValues =
		values.operations.includes("dp") &&
		values.data_type === "spatioTemporal"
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
			: values.operations.includes("dp") && values.data_type === "medical" ?{
				medical: {
					differential_privacy:{
					dp_max_value_output_attribute: 50,
					},
				},
			}
			: values.operations.includes("k_anonymize") && values.data_type === "medical"
			? {
					medical: {
						insensitive_columns: insensitiveColumnOptions,
						// allow_record_suppression: false,
					},
			  }
			: values.operations.includes("k_anonymize") && values.data_type === "spatioTemporal"
			? {
					spatioTemporal: {
						insensitive_columns: insensitiveColumnOptions,
						// allow_record_suppression: false,
					},
			  }
			: {};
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
				<CustomButton
					onClick={() => {
						if (values.operations.includes("dp")) {
							dispatch(incrementByAmount(4));
						} else if (values.operations.includes("k_anonymize")) {
							dispatch(incrementByAmount(3));
						}
					}}
					startIcon={<ArrowBackIcon />}
				>
					Previous
				</CustomButton>

				<CustomButton
					startIcon={<ReplayIcon />}
					onClick={() => {
						form.reset();
						dispatch(incrementByAmount(2));
					}}
					color="#c77d00"
				>
					Reset
				</CustomButton>

				<CustomButton
					endIcon={<PlayCircleOutlineIcon />}
					onClick={() => {
						if (
							values.operations.includes("dp") &&
							values.data_type === "spatioTemporal"
						) {
							dispatch(incrementByAmount(7));
							dispatch(runPipeline(mergedValues));
						} else if (
							values.operations.includes("dp") &&
							values.data_type === "medical"
						) {
							dispatch(incrementByAmount(8));
							dispatch(runPipeline(mergedValues));
						} else if (values.operations.includes("k_anonymize")) {
							dispatch(incrementByAmount(7));
							dispatch(runPipeline(mergedValues));
						}
					}}
					color="#009e5f"
				>
					Run
				</CustomButton>
				{values.operations.includes("dp") && (
					<CustomButton
						endIcon={<WorkspacePremiumIcon />}
						onClick={() => {
							localStorage.setItem(
								"formValues",
								JSON.stringify(mergedValues),
							);
							dispatch(runTeePipeline(mergedValues));
						}}
						color="#009e5f"
					>
						Run in TEE
					</CustomButton>
				)}
			</div>
		</div>
	);
};

export default Summary;

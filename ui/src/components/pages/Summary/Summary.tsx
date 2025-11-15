/* eslint-disable no-mixed-spaces-and-tabs */
import { Typography } from "@mui/material";
import InputValues from "@/components/ReusableComponents/InputValues/InputValues";
import { FormControlContext, FormValuesContext } from "@/components/pages";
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
import FullScreenLoader from "@/components/ReusableComponents/FullScreenLoader/FullScreenLoader";
import {
	medicalSuppressionDropdownOptions,
	spatioTemporalSuppressionDropdownOptions,
} from "@/constants/dropdownOptions";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ReplayIcon from "@mui/icons-material/Replay";

const Summary = () => {
	const values = useContext(FormValuesContext);
	const pipelineStatus = useSelector(getPipelineStatus);
	const form = useContext(FormControlContext);

	const getInsensitiveColumnOptions = (dataType, values) => {
		const options =
			dataType === "medical"
				? medicalSuppressionDropdownOptions
				: dataType === "spatioTemporal"
					? spatioTemporalSuppressionDropdownOptions
					: [];
		const dataValues = values[dataType];

		if (!dataValues) {
			return options;
		}

		const selectedColumns = [
			...(dataValues.suppress || []),
			...(dataValues.pseudonymize || []),
			...(dataValues.generalize || []),
			...(dataValues.sensitive_column || []),
		];

		// Return options that are not selected as sensitive columns
		return options.filter((option) => !selectedColumns.includes(option));
	};

	const insensitiveColumnOptions = getInsensitiveColumnOptions(
		values.data_type,
		values,
	);

	const initialValues =
		values.operations?.includes("dp") &&
		values.data_type === "spatioTemporal"
			? {
					spatioTemporal: {
						spatial_generalize: {
							spatial_attribute: "location.coordinates",
							filter_attribute: "license_plate",
							filter_attribute_by: ["HAT", "Date"],
							h3_resolution:
								values[values.data_type]?.spatial_generalize
									?.h3_resolution || 7,
						},
						temporal_generalize: {
							temporal_attribute: "observationDateTime",
							start_time:
								values[values.data_type]?.temporal_generalize
									?.start_time || 5,
							end_time:
								values[values.data_type]?.temporal_generalize
									?.end_time || 20,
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
			: values.operations?.includes("dp") &&
				  values.data_type === "medical"
				? {
						medical: {
							differential_privacy: {
								dp_max_value_output_attribute: 50,
							},
						},
					}
				: values.operations?.includes("k_anonymize") &&
					  values.operations?.includes("chunking")
					? {
							chunk_directory: "SKALD/test_chunk_small1.csv",
							hardcoded_min_max: {
								Age: [19, 85],
								BMI: [12.7, 35.8],
								"PIN Code": [560001, 591346],
							},
						}
					: values.operations?.includes("k_anonymize") &&
						  !values.operations?.includes("chunking")
						? {
								[values.data_type]: {
									insensitive_columns:
										insensitiveColumnOptions,
									allow_record_suppression:
										values[values.data_type]
											?.allow_record_suppression || false,
									l_diversity: {
										check:
											values[values.data_type]
												?.l_diversity?.check || false,
										l:
											values[values.data_type]
												?.l_diversity?.l || 1,
									},
									t_closeness: {
										check:
											values[values.data_type]
												?.t_closeness?.check || false,
										t:
											values[values.data_type]
												?.t_closeness?.t || 99999,
									},
								},
							}
						: {};
	const finalOutput = convertStringsToNumbers(values);

	if (values.operations?.includes("chunking")) {
		//delete finalOutput.dataset_name;

		if (finalOutput[values.data_type]?.quasi_identifiers) {
			const selectedQuasiIdentifiers =
				finalOutput[values.data_type].quasi_identifiers;
			const transformedQuasiIdentifiers = {
				categorical: [],
				numerical: [],
			};

			const chunkingTypeMapping = {
				Age: "int",
				BMI: "float",
				"PIN Code": "int",
			};

			selectedQuasiIdentifiers.forEach((option) => {
				if (option === "Blood Group") {
					transformedQuasiIdentifiers.categorical.push({
						column: option,
					});
				} else if (option === "BMI") {
					transformedQuasiIdentifiers.numerical.push({
						column: option,
						encode: true,
						type: "float",
						size:
							finalOutput[values.data_type]?.numerical?.[option]
								?.size || 2,
					});
				} else {
					const numericalConfig = {
						column: option,
						encode:
							finalOutput[values.data_type]?.numerical?.[
								option
							]?.encode?.includes(true) || false,
						type: chunkingTypeMapping[option] || "int",
						size:
							finalOutput[values.data_type]?.numerical?.[option]
								?.size || 2,
					};
					transformedQuasiIdentifiers.numerical.push(numericalConfig);
				}
			});

			finalOutput[values.data_type].quasi_identifiers =
				transformedQuasiIdentifiers;
			delete finalOutput[values.data_type].numerical;
		}
	}

	const mergedValues = deepMerge(finalOutput, initialValues);

	const dispatch = useDispatch();

	useEffect(() => {
		dispatch(updateFormValues(mergedValues));
	}, [dispatch, mergedValues]);

	return (
		<div className="formComponent">
			{pipelineStatus === "pending" && <FullScreenLoader />}
			<Typography variant="h5">Summary</Typography>
			{values.operations?.includes("dp") ? (
				<InputValues values={mergedValues} />
			) : values.operations?.includes("k_anonymize") ||
			  values.operations?.includes("chunking") ? (
				<InputValues values={mergedValues} />
			) : null}

			<div className="buttons">
				<CustomButton
					onClick={() => {
						if (values.operations?.includes("dp")) {
							dispatch(incrementByAmount(4));
						} else if (
							values.operations?.includes("k_anonymize") ||
							values.operations?.includes("chunking")
						) {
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
						dispatch(incrementByAmount(7));
						dispatch(runPipeline(mergedValues));
					}}
					color="#009e5f"
				>
					Run
				</CustomButton>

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
			</div>
		</div>
	);
};

export default Summary;

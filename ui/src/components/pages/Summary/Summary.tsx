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
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ReplayIcon from "@mui/icons-material/Replay";
import {
	getDPDefaults,
	getARXDefaults,
	getSKALDDefaults,
} from "./summaryDefaults";
import {
	transformQuasiIdentifiersForSKALD,
	needsTransformation,
} from "../KAnonymization/SKALD/transform";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";

const Summary = () => {
	const values = useContext(FormValuesContext);
	const pipelineStatus = useSelector(getPipelineStatus);
	const form = useContext(FormControlContext);
	const datasetColumns = useSelector(getDatasetColumns);
	const columnTypes = useSelector(getDatasetColumnTypes);

	const getInsensitiveColumnOptions = (dataType, values, allColumns) => {
		const dataValues = values[dataType];

		if (!dataValues || !allColumns || allColumns.length === 0) {
			return allColumns || [];
		}

		const selectedColumns = [
			...(dataValues.suppress || []),
			...(dataValues.pseudonymize || []),
			...(dataValues.encrypt || []),
			...(dataValues.generalize || []),
			...(dataValues.sensitive_column || []),
		];

		// Return options that are not selected in any operation
		return allColumns.filter((option) => !selectedColumns.includes(option));
	};

	const insensitiveColumnOptions = getInsensitiveColumnOptions(
		values.data_type,
		values,
		datasetColumns,
	);

	// Determine initial values based on operations
	const getInitialValues = () => {
		const operations = values.operations || [];
		const dataType = values.data_type;

		// DP (Differential Privacy) defaults
		if (operations.includes("dp")) {
			return getDPDefaults(dataType, values);
		}

		// SKALD (Chunking + K-Anonymization) defaults
		if (operations.includes("SKALD")) {
			return getSKALDDefaults(dataType, values);
		}

		// ARX (K-Anonymization only) defaults
		if (operations.includes("k_anonymize")) {
			return getARXDefaults(dataType, values, insensitiveColumnOptions);
		}

		return {};
	};

	const initialValues = getInitialValues();
	const finalOutput = convertStringsToNumbers(values);

	delete finalOutput.fetch_url;
	delete finalOutput.dataset_type;
	delete finalOutput.dataset_name;

	// Transform SKALD quasi_identifiers before merging
	if (
		values.operations?.includes("SKALD") &&
		finalOutput[values.data_type]?.quasi_identifiers
	) {
		const selectedQuasiIdentifiers =
			finalOutput[values.data_type].quasi_identifiers;

		if (needsTransformation(selectedQuasiIdentifiers)) {
			const numericalValues = finalOutput[values.data_type]?.numerical;
			const transformedQuasiIdentifiers =
				transformQuasiIdentifiersForSKALD(
					selectedQuasiIdentifiers,
					numericalValues,
					columnTypes
				);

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
		  values.operations?.includes("SKALD") ? (
			<InputValues values={mergedValues} />
		) : (
			<InputValues values={mergedValues} />
		)}
			

			<div className="buttons">
				<CustomButton
					onClick={() => {
						if (values.operations?.includes("dp")) {
							dispatch(incrementByAmount(4));
						} else if (
							values.operations?.includes("k_anonymize") ||
							values.operations?.includes("SKALD")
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

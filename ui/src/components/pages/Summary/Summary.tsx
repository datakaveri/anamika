/* eslint-disable no-mixed-spaces-and-tabs */
import { Typography } from "@mui/material";
import InputValues from "@/components/ReusableComponents/InputValues/InputValues";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext, useEffect } from "react";
import { convertStringsToNumbers } from "@/utils/convertStringsToNumbers";
import { deepMerge } from "@/utils/deepMerge";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/store/store";
import { updateFormValues } from "@/store/pipeline/pipelineSlice";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { deployEnclave } from "@/store/runTEE/deployEnclaveSlice";
import { clearJwt } from "@/store/fetchJWT/fetchJWTSlice";
import { resetAttestation } from "@/store/attestationStatus/attestationStatusSlice";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ReplayIcon from "@mui/icons-material/Replay";
import { Alert, CircularProgress } from "@mui/material";
import {
	getDPDefaults,
	getARXDefaults,
	getSKALDDefaults,
} from "./summaryDefaults";
import {
	transformQuasiIdentifiersForSKALD,
	needsTransformation,
	transformMaskingForConfig,
	needsMaskingTransformation,
} from "../KAnonymization/SKALD/transform";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";

const Summary = () => {
	const values = useContext(FormValuesContext);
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
			...(dataValues.encrypt || []),
			...(dataValues.generalize || []),
			...(dataValues.sensitive_column || []),
			...(dataValues.hashing_with_salt || []),
			...(dataValues.masking || []),
			...(dataValues.tokenization || []),
			...(dataValues.charcloak || []),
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
			const sizeValues = finalOutput[values.data_type]?.size || {};
			const transformedQuasiIdentifiers =
				transformQuasiIdentifiersForSKALD(
					selectedQuasiIdentifiers,
					numericalValues,
					columnTypes,
					sizeValues
				);

			finalOutput[values.data_type].quasi_identifiers =
				transformedQuasiIdentifiers;
			delete finalOutput[values.data_type].numerical;
		}
	}

		// Transform masking data before merging
		if (
			values.operations?.includes("masking") &&
			finalOutput[values.data_type]?.masking
		) {
			const selectedMaskingColumns =
				finalOutput[values.data_type].masking;

			if (needsMaskingTransformation(selectedMaskingColumns)) {
				const maskingParams = finalOutput[values.data_type]?.masking_params || {};
				const transformedMasking = transformMaskingForConfig(
					selectedMaskingColumns,
					maskingParams
				);

				finalOutput[values.data_type].masking = transformedMasking;
				delete finalOutput[values.data_type].masking_params;
			}
		}

		// Transform encryption data: array of column names + encrypt_params -> array of { [col]: { format_preserving } }
		if (
			values.operations?.includes("encrypt") &&
			Array.isArray(finalOutput[values.data_type]?.encrypt)
		) {
			const encryptColumns = finalOutput[values.data_type].encrypt;
			const firstEl = encryptColumns[0];
			const needsTransform =
				encryptColumns.length > 0 && typeof firstEl === "string";
			if (needsTransform) {
				const encryptParams = finalOutput[values.data_type]?.encrypt_params || {};
				finalOutput[values.data_type].encrypt = encryptColumns.map((col: string) => ({
					[col]: {
						format_preserving: encryptParams[col]?.format_preserving ?? false,
					},
				}));
				delete finalOutput[values.data_type].encrypt_params;
			}
		}

		// Transform tokenization data: array of column names -> array of { column, prefix, digits }
		if (
			values.operations?.includes("tokenization") &&
			Array.isArray(finalOutput[values.data_type]?.tokenization)
		) {
			const tokenizationColumns = finalOutput[values.data_type].tokenization;
			const firstEl = tokenizationColumns[0];
			const needsTransform =
				tokenizationColumns.length > 0 && typeof firstEl === "string";
			if (needsTransform) {
				finalOutput[values.data_type].tokenization = tokenizationColumns.map(
					(col: string) => ({
						column: col,
						prefix: "TK-",
						digits: 8,
					})
				);
			}
		}

		const mergedValues = deepMerge(finalOutput, initialValues);

	const dispatch = useDispatch<AppDispatch>();
	const deployStatus = useSelector((state: RootState) => state.deployEnclave.status);
	const deployError = useSelector((state: RootState) => state.deployEnclave.error);
	const deployMessage = useSelector((state: RootState) => state.deployEnclave.message);

	useEffect(() => {
		dispatch(updateFormValues(mergedValues));
	}, [dispatch, mergedValues]);

	const handleRunApplication = async () => {
		try {
			localStorage.setItem(
				"formValues",
				JSON.stringify(mergedValues),
			);
			
			dispatch(clearJwt());
			dispatch(resetAttestation());
			
			await dispatch(deployEnclave(values.operations?.includes("dp"))).unwrap();
			
			dispatch(incrementByAmount(values.operations?.includes("dp") ? 7 : 6));
		} catch (error) {
		}
	};

	return (
		<div className="formComponent">
		<Typography variant="h5">Summary</Typography>
		{values.operations?.includes("dp") ? (
			<InputValues values={mergedValues} />
		) : values.operations?.includes("k_anonymize") ||
		  values.operations?.includes("SKALD") ? (
			<InputValues values={mergedValues} />
		) : (
			<InputValues values={mergedValues} />
		)}
			

			{deployError && (
				<Alert severity="error" sx={{ mt: 2, mb: 2 }}>
					{deployError}
				</Alert>
			)}

			{deployMessage && (
				<Alert severity="success" sx={{ mt: 2, mb: 2 }}>
					{deployMessage}
				</Alert>
			)}

			<div className="buttons">
				<CustomButton
					onClick={() => {
						if (values.operations?.includes("dp")) {
							dispatch(incrementByAmount(5));
						} else {
							dispatch(decrement());
						}
					}}
					startIcon={<ArrowBackIcon />}
					disabled={deployStatus === 'loading'}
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
					disabled={deployStatus === 'loading'}
				>
					Reset
				</CustomButton>

				<CustomButton
					endIcon={deployStatus === 'loading' ? <CircularProgress size={20} color="inherit" /> : <PlayArrowIcon />}
					onClick={handleRunApplication}
					color="#009e5f"
					disabled={deployStatus === 'loading'}
				>
					{deployStatus === 'loading' ? 'Deploying...' : 'Run the Application'}
				</CustomButton>
			</div>
		</div>
	);
};

export default Summary;

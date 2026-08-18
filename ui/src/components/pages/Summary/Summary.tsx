/* eslint-disable no-mixed-spaces-and-tabs */
import { Typography, Alert, CircularProgress, Box, Button } from "@mui/material";
import InputValues from "@/components/ReusableComponents/InputValues/InputValues";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext, useEffect, useState } from "react";
import { convertStringsToNumbers } from "@/utils/convertStringsToNumbers";
import { deepMerge } from "@/utils/deepMerge";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/store/store";
import { updateFormValues } from "@/store/pipeline/pipelineSlice";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { deployEnclave } from "@/store/runTEE/deployEnclaveSlice";
import { ENCLAVE_APP } from "@/store/runTEE/thunks/deployEnclaveThunk";
import { getLocalDatasetFormat } from "@/store/localDataset/localDatasetSlice";
import { clearJwt } from "@/store/fetchJWT/fetchJWTSlice";
import { resetAttestation } from "@/store/attestationStatus/attestationStatusSlice";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import {
	getIncompleteMaskingColumns,
	describeMaskingIssue,
} from "@/utils/maskingValidation";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ReplayIcon from "@mui/icons-material/Replay";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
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
	const [isSummaryExpanded, setIsSummaryExpanded] = useState(false);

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

		return allColumns.filter((option) => !selectedColumns.includes(option));
	};

	const insensitiveColumnOptions = getInsensitiveColumnOptions(
		values.data_type,
		values,
		datasetColumns,
	);

	const getInitialValues = () => {
		const operations = values.operations || [];
		const dataType = values.data_type;

		if (operations.includes("dp")) {
			return getDPDefaults(dataType, values);
		}

		if (operations.includes("SKALD")) {
			const skaldDefaults = getSKALDDefaults(dataType, values);
			if (!dataType) return skaldDefaults;
			return {
				...skaldDefaults,
				[dataType]: {
					...skaldDefaults?.[dataType],
					k_anonymize: {
						k: values?.[dataType]?.k_anonymize?.k ?? 15,
					},
					suppression_limit:
						values?.[dataType]?.suppression_limit ?? 0.01,
				},
			};
		}

		if (operations.includes("k_anonymize")) {
			return getARXDefaults(dataType, values, insensitiveColumnOptions);
		}

		return {};
	};

	const initialValues = getInitialValues();
	const finalOutput = convertStringsToNumbers(values);
	const dataType = values.data_type;

	delete finalOutput.fetch_url;
	delete finalOutput.dataset_type;
	delete finalOutput.dataset_name;

	// Strip technique fields for any operation that was removed (deleted via the delete icon)
	const activeOps: string[] = values.operations || [];
	if (dataType && finalOutput[dataType]) {
		const dt = finalOutput[dataType];
		if (!activeOps.includes("suppress")) delete dt.suppress;
		if (!activeOps.includes("hashing_with_salt")) delete dt.hashing_with_salt;
		if (!activeOps.includes("encrypt")) { delete dt.encrypt; delete dt.encrypt_params; }
		if (!activeOps.includes("masking")) { delete dt.masking; delete dt.masking_params; }
		if (!activeOps.includes("tokenization")) delete dt.tokenization;
		if (!activeOps.includes("charcloak")) delete dt.charcloak;
		if (!activeOps.includes("SKALD")) {
			delete dt.quasi_identifiers;
			delete dt.generalize;
			delete dt.categorical_hierarchies;
		}
	}

	if (values.operations?.includes("dp") && dataType && finalOutput[dataType]) {
		const dpConfig = finalOutput[dataType];
		const sourceQueries =
			Array.isArray(dpConfig.queries) && dpConfig.queries.length > 0
				? dpConfig.queries
				: [
						{
							query: dpConfig.query || "mean",
							attribute: dpConfig.attribute,
							bin_width: dpConfig.bin_width,
							epsilon: dpConfig.epsilon,
							min_value: dpConfig.min_value,
							max_value: dpConfig.max_value,
							count_attribute: dpConfig.count_attribute,
							count_operator: dpConfig.count_operator,
							count_value: dpConfig.count_value,
						},
				  ];

		dpConfig.queries = sourceQueries.map((query: any) => {
			const queryType = query?.query || "mean";
			const normalizedQuery: any = {
				query: queryType,
				epsilon: query?.epsilon,
				min_value: query?.min_value,
				max_value: query?.max_value,
			};

			if (queryType === "count") {
				normalizedQuery.count_attribute =
					query?.count_attribute ?? query?.attribute ?? dpConfig.attribute;
				normalizedQuery.count_operator = query?.count_operator;
				normalizedQuery.count_value = query?.count_value;
			} else {
				normalizedQuery.attribute =
					query?.attribute ?? query?.count_attribute ?? dpConfig.attribute;
			}

			if (queryType === "histogram" && query?.bin_width !== undefined) {
				normalizedQuery.bin_width = query.bin_width;
			}

			return normalizedQuery;
		});

		delete dpConfig.query;
		delete dpConfig.attribute;
		delete dpConfig.bin_width;
		delete dpConfig.epsilon;
		delete dpConfig.min_value;
		delete dpConfig.max_value;
		delete dpConfig.count_attribute;
		delete dpConfig.count_operator;
		delete dpConfig.count_value;
	}

	if (
		values.operations?.includes("SKALD") &&
		finalOutput[values.data_type]?.quasi_identifiers
	) {
		const selectedQuasiIdentifiers = finalOutput[values.data_type].quasi_identifiers;

		if (needsTransformation(selectedQuasiIdentifiers)) {
			const numericalValues = finalOutput[values.data_type]?.numerical;
			const sizeValues = finalOutput[values.data_type]?.size || {};
			const transformedQuasiIdentifiers = transformQuasiIdentifiersForSKALD(
				selectedQuasiIdentifiers,
				numericalValues,
				columnTypes,
				sizeValues,
			);

			finalOutput[values.data_type].quasi_identifiers = transformedQuasiIdentifiers;
			delete finalOutput[values.data_type].numerical;
		}

		// Strip empty fixed_bins entries
		const fixedBins = finalOutput[values.data_type]?.fixed_bins;
		if (fixedBins && typeof fixedBins === "object") {
			const cleaned = Object.fromEntries(
				Object.entries(fixedBins).filter(
					([, v]) => Array.isArray(v) && (v as any[]).length > 0,
				),
			);
			if (Object.keys(cleaned).length > 0) {
				finalOutput[values.data_type].fixed_bins = cleaned;
			} else {
				delete finalOutput[values.data_type].fixed_bins;
			}
		}
	}

	if (values.operations?.includes("masking") && finalOutput[values.data_type]?.masking) {
		const selectedMaskingColumns = finalOutput[values.data_type].masking;

		if (needsMaskingTransformation(selectedMaskingColumns)) {
			const maskingParams = finalOutput[values.data_type]?.masking_params || {};
			const transformedMasking = transformMaskingForConfig(
				selectedMaskingColumns,
				maskingParams,
			);

			finalOutput[values.data_type].masking = transformedMasking;
			delete finalOutput[values.data_type].masking_params;
		}
	}

	if (
		values.operations?.includes("encrypt") &&
		Array.isArray(finalOutput[values.data_type]?.encrypt)
	) {
		const encryptColumns = finalOutput[values.data_type].encrypt;
		const firstEl = encryptColumns[0];
		const needsTransform = encryptColumns.length > 0 && typeof firstEl === "string";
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

	if (
		values.operations?.includes("tokenization") &&
		Array.isArray(finalOutput[values.data_type]?.tokenization)
	) {
		const tokenizationColumns = finalOutput[values.data_type].tokenization;
		const firstEl = tokenizationColumns[0];
		const needsTransform = tokenizationColumns.length > 0 && typeof firstEl === "string";
		if (needsTransform) {
			finalOutput[values.data_type].tokenization = tokenizationColumns.map(
				(col: string) => ({
					column: col,
					prefix: "TK-",
					digits: 8,
				}),
			);
		}
	}

	const mergedValues = deepMerge(finalOutput, initialValues);

	const dispatch = useDispatch<AppDispatch>();
	const datasetFormat = useSelector(getLocalDatasetFormat);
	const deployStatus = useSelector((state: RootState) => state.deployEnclave.status);
	const deployError = useSelector((state: RootState) => state.deployEnclave.error);
	const deployMessage = useSelector((state: RootState) => state.deployEnclave.message);

	useEffect(() => {
		dispatch(updateFormValues(mergedValues));
	}, [dispatch, mergedValues]);

	// A masked column with no character positions and no usable regex rule passes
	// through untouched. The run would succeed and the output would still contain
	// the sensitive field — so block it here rather than fail silently.
	const incompleteMaskingColumns = getIncompleteMaskingColumns(values, values?.data_type);
	const hasMaskingIssue = incompleteMaskingColumns.length > 0;

	const handleRunApplication = async () => {
		if (hasMaskingIssue) return;
		try {
			localStorage.setItem("formValues", JSON.stringify(mergedValues));
			dispatch(clearJwt());
			dispatch(resetAttestation());
			const isDPFlow = values.operations?.includes("dp");
			// DICOM is a SKALD variant pulled as a separate enclave app; DP flow is unaffected.
			const application = isDPFlow
				? ENCLAVE_APP.DP
				: datasetFormat === "dicom"
					? ENCLAVE_APP.SKALD_DICOM
					: datasetFormat === "image"
						? ENCLAVE_APP.SKALD_IMAGE
						: ENCLAVE_APP.SKALD;
			await dispatch(deployEnclave(application)).unwrap();
			dispatch(incrementByAmount(isDPFlow ? 8 : 7));
		} catch (error) {
		}
	};

	return (
		<div className="formComponent">
			<Box
				sx={{
					display: "flex",
					alignItems: "center",
					justifyContent: "space-between",
				}}
			>
				<Typography variant="h5">Summary</Typography>
				<Button
					size="small"
					variant="outlined"
					startIcon={isSummaryExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					onClick={() => setIsSummaryExpanded((prev) => !prev)}
				>
					{isSummaryExpanded ? "Minimize" : "Maximize"}
				</Button>
			</Box>

			{isSummaryExpanded && <InputValues values={mergedValues} />}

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

			{hasMaskingIssue && (
				<Alert severity="warning" sx={{ mt: 2, mb: 2 }}>
					<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
						Masking is not configured yet
					</Typography>
					<Typography variant="body2">
						{describeMaskingIssue(incompleteMaskingColumns)} Open the{" "}
						<strong>Masking</strong> section above and select at least one character
						position, or add a regex rule, for each of them.
					</Typography>
				</Alert>
			)}

			<div className="buttons">
				<CustomButton
					onClick={() => {
						if (values.operations?.includes("dp")) {
							dispatch(incrementByAmount(6));
						} else {
							dispatch(decrement());
						}
					}}
					startIcon={<ArrowBackIcon />}
					disabled={deployStatus === "loading"}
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
					disabled={deployStatus === "loading"}
				>
					Reset
				</CustomButton>

				<CustomButton
					endIcon={
						deployStatus === "loading" ? (
							<CircularProgress size={20} color="inherit" />
						) : (
							<PlayArrowIcon />
						)
					}
					onClick={handleRunApplication}
					color="#009e5f"
					disabled={deployStatus === "loading" || hasMaskingIssue}
				>
					{deployStatus === "loading" ? "Deploying..." : "Run the Application"}
				</CustomButton>
			</div>
		</div>
	);
};

export default Summary;

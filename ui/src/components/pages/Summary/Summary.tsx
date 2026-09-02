/* eslint-disable no-mixed-spaces-and-tabs */
import { Typography, Alert, Box, Button } from "@mui/material";
import InputValues from "@/components/ReusableComponents/InputValues/InputValues";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import { useContext, useEffect, useState } from "react";
import { convertStringsToNumbers } from "@/utils/convertStringsToNumbers";
import { deepMerge } from "@/utils/deepMerge";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch } from "@/store/store";
import { updateFormValues } from "@/store/pipeline/pipelineSlice";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getLocalDatasetFormat } from "@/store/localDataset/localDatasetSlice";
import { resetAttestation } from "@/store/attestationStatus/attestationStatusSlice";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import {
	getIncompleteMaskingColumns,
	describeMaskingIssue,
} from "@/utils/maskingValidation";
import { getRunBlockers } from "@/utils/runValidation";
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
	const datasetFormat = useSelector(getLocalDatasetFormat);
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
		if (!activeOps.includes("free_text_anonymization")) delete dt.free_text_anonymization;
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

	if (
		values.operations?.includes("free_text_anonymization") &&
		Array.isArray(finalOutput[values.data_type]?.free_text_anonymization)
	) {
		const columns = finalOutput[values.data_type].free_text_anonymization;
		finalOutput[values.data_type].free_text_anonymization = {
			enabled: columns.length > 0,
			columns,
			staged_input_path: "output/sanitized_input.csv",
			minimum_confidence: 0.75,
			on_failure: "fail",
			audit_output_path: "output/anonymization_audit.json",
		};
	}

	const mergedValues = deepMerge(finalOutput, initialValues);

	const dispatch = useDispatch<AppDispatch>();

	useEffect(() => {
		dispatch(updateFormValues(mergedValues));
	}, [dispatch, mergedValues]);

	// A masked column with no character positions and no usable regex rule passes
	// through untouched. The run would succeed and the output would still contain
	// the sensitive field — so block it here rather than fail silently.
	const incompleteMaskingColumns = getIncompleteMaskingColumns(values, values?.data_type);
	const hasMaskingIssue = incompleteMaskingColumns.length > 0;

	// Required configuration that is missing entirely: no technique assigned, or
	// k / suppression limit left blank. Checked against the live form values
	// rather than mergedValues, which has defaults merged over the top. The
	// format decides which rules apply — image de-identification configures
	// itself through skald_image rather than through `operations`.
	const runBlockers = getRunBlockers(values, datasetFormat);
	const cannotRun = hasMaskingIssue || runBlockers.length > 0;

	/**
	 * Move on to attestation.
	 *
	 * There is no deploy step any more. The fleet is already running and attested;
	 * which enclave takes this work is the scheduler's decision, made after
	 * submission, and the application name travels with the job instead
	 * (POST /jobs). Deploying one here would have been asking for an enclave to be
	 * held open for a browser session that no longer needs to stay open.
	 */
	const handleRunApplication = () => {
		if (cannotRun) return;
		localStorage.setItem("formValues", JSON.stringify(mergedValues));
		dispatch(resetAttestation());
		const isDPFlow = values.operations?.includes("dp");
		dispatch(incrementByAmount(isDPFlow ? 8 : 7));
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

			{runBlockers.length > 0 && (
				<Alert severity="warning" sx={{ mt: 2, mb: 2 }}>
					<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
						{runBlockers.length === 1
							? "This run is not ready yet"
							: "This run is missing required settings"}
					</Typography>
					{runBlockers.map((blocker) => (
						<Typography key={blocker.id} variant="body2">
							{blocker.message}
						</Typography>
					))}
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
					endIcon={<PlayArrowIcon />}
					onClick={handleRunApplication}
					color="#009e5f"
					disabled={cannotRun}
				>
					Run the Application
				</CustomButton>
			</div>
		</div>
	);
};

export default Summary;

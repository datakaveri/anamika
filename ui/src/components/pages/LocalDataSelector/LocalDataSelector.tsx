import { useContext, useEffect, useState } from "react";
import { useTheme } from "@mui/material/styles";
import { useDispatch, useSelector } from "react-redux";
import {
	Alert,
	Autocomplete,
	Box,
	CardHeader,
	Chip,
	Container,
	FormControlLabel,
	Radio,
	RadioGroup,
	Skeleton,
	TextField,
	Typography,
} from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import FileUploader from "@/components/ReusableComponents/FileUploader/FileUploader";
import DatasetPreview from "@/components/ReusableComponents/DatasetPreview/DatasetPreview";
import ImagePreview from "@/components/ReusableComponents/ImagePreview/ImagePreview";
import { extractColumnNames } from "@/utils/extractColumnNames";
import { setDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { setDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";
import { detectAllColumnTypes } from "@/utils/detectColumnTypes";
import {
	setLocalDatasetMetadata,
	setLocalDatasetError,
	clearLocalDataset,
	getLocalDatasetName,
	getLocalDatasetIsLoaded,
	getLocalDatasetError,
	getLocalDatasetPreviewRows,
	getLocalDatasetFormat,
	getLocalDatasetSheets,
	LocalDatasetFormat,
} from "@/store/localDataset/localDatasetSlice";
import { localFileRef } from "@/store/localDataset/localFileRef";
import {
	setInputBlobUrl,
	setOutputContainerUrl,
	setKeyVaultUrl,
} from "@/store/blobUrls/blobUrlsSlice";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { resetTechniqueConfig } from "@/utils/configReset";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { readDicom } from "@/utils/dicom";
import {
	readWorkbookSheets,
	unionColumns,
	commonColumns,
	columnTypesAcrossSheets,
} from "@/utils/joinSheets";
import "../styles.scss";

// Human-readable label for the sample's input type (defaults to CSV).
const FORMAT_LABEL: Record<string, string> = {
	csv: "CSV",
	json: "JSON",
	excel: "Excel",
	dicom: "DICOM",
	image: "Image",
};

const PREVIEW_ROWS_COUNT = 10;

const OUTPUT_CONTAINER_URL = "https://anondata2.blob.core.windows.net/output-data/";
const KEY_VAULT_URL = "https://anon-kv-p3dx.vault.azure.net/secrets/dataset-encryption-key/16452680acef4400baa1363dbb6d0bb6";

interface SampleDataset {
	id: string;
	name: string;
	description: string;
	domain: string;
	csvPath: string; // local preview file (.csv, or .dcm for DICOM samples)
	inputBlobUrl: string;
	format?: LocalDatasetFormat; // defaults to "csv"
}

const SAMPLE_DATASETS: SampleDataset[] = [
	{
		id: "healthcare_standard",
		name: "Healthcare — Standard",
		description: "Patient records with correctly named columns. Baseline: correct names, correct data.",
		domain: "Healthcare",
		csvPath: "/samples/healthcare_standard.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/healthcare_standard.csv.enc",
	},
	{
		id: "healthcare_mismatch",
		name: "Healthcare — Column Mismatch",
		description: "Columns named SSN/ZIP but containing Aadhaar/Indian pincodes. Tests: value-vs-name mismatch.",
		domain: "Healthcare",
		csvPath: "/samples/healthcare_mismatch.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/healthcare_mismatch.csv.enc",
	},
	{
		id: "telangana_ration",
		name: "Telangana — Ration Card Data",
		description: "Synthetic ration card records with Aadhaar UIDs, caste, and location. Tests: DPDPA 2023 compliance.",
		domain: "Telangana",
		csvPath: "/samples/telangana_ration.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/telangana_ration.csv.enc",
	},
	{
		id: "banking_transactions",
		name: "Banking — Transactions",
		description: "Account and transaction data with IFSC codes. Tests: financial domain, charcloak technique.",
		domain: "Banking",
		csvPath: "/samples/banking_transactions.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/banking_transactions.csv.enc",
	},
	{
		id: "healthcare_records_json",
		name: "Healthcare — Records (JSON)",
		description: "Patient records as a JSON array (Aadhaar, contact, clinical fields). Tests: JSON input.",
		domain: "Healthcare",
		csvPath: "/samples/healthcare_records.json",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/healthcare_records.json.enc",
		format: "json",
	},
	{
		id: "healthcare_multi_xlsx",
		name: "Healthcare — Multi-sheet (Excel)",
		description: "Workbook with Patients / Visits / Billing sheets. Tests: multi-sheet Excel input.",
		domain: "Healthcare",
		csvPath: "/samples/healthcare_multi.xlsx",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/healthcare_multi.xlsx.enc",
		format: "excel",
	},
	{
		id: "traffic_plate_closeup",
		name: "Traffic — Plate Close-up (Image)",
		description: "Street scene with a legible number plate, pedestrians and a camera watermark. Tests: all three redaction classes.",
		domain: "Mobility",
		csvPath: "/samples/traffic_plate_closeup.png",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/traffic_plate_closeup.png.enc",
		format: "image",
	},
	{
		id: "traffic_wide_angle",
		name: "Traffic — Wide Angle (Image)",
		description: "Distant, oblique plates plus a motorcyclist and a camera watermark. Tests: detection sensitivity on small objects.",
		domain: "Mobility",
		csvPath: "/samples/traffic_wide_angle.png",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/traffic_wide_angle.png.enc",
		format: "image",
	},
	{
		id: "vida_knee_mr",
		name: "Medical Imaging — Knee MRI (DICOM)",
		description: "Knee MR with burned-in PHI. Tests: DICOM de-identification (tags + pixel text).",
		domain: "Healthcare",
		csvPath: "/samples/Vida_Knee_MR_Comp_DR-Gain_DR_1005_1_2021_04_27_14_44_20_58_57125557_burned.dcm",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/Vida_Knee_MR_Comp_DR-Gain_DR_1005_1_2021_04_27_14_44_20_58_57125557_burned.dcm.enc",
		format: "dicom",
	},
	{
		id: "chest_xray_burned_1",
		name: "Chest X-ray — Burned-in PHI (DICOM)",
		description: "DX chest radiograph, 2022x2022, carrying patient name and ID in the tags and BurnedInAnnotation=YES. Tests: tag and pixel-text de-identification together.",
		domain: "Healthcare",
		csvPath: "/samples/chest_xray_burned_in_sample_1_2b67506e-7168-4.dcm",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/chest_xray_burned_in_sample_1_2b67506e-7168-4.dcm.enc",
		format: "dicom",
	},
	{
		id: "chest_xray_burned_2",
		name: "Chest X-ray — Portable AP (DICOM)",
		description: "Portable AP chest DX with a patient name embedded in the StudyDescription text. Tests: PHI hiding in free-text description fields, not just the obvious tags.",
		domain: "Healthcare",
		csvPath: "/samples/chest_xray_burned_in_sample_2_c4d30fff-ff30-4.dcm",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/chest_xray_burned_in_sample_2_c4d30fff-ff30-4.dcm.enc",
		format: "dicom",
	},
	{
		id: "chest_cr_large",
		name: "Chest CR — Large Study (DICOM)",
		description: "30 MB computed-radiography chest study. Its identifying tags arrive already encrypted, so it exercises large-file handling rather than tag redaction.",
		domain: "Healthcare",
		csvPath: "/samples/File_000002_3.dcm",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/File_000002_3.dcm.enc",
		format: "dicom",
	},
];

// Curated build mode: restrict the Data step to a fixed set of pre-configured
// samples and hide the generic upload option entirely. Off by default so the
// full dev/test experience (all samples + all upload formats) is unaffected —
// flip to true only in the build meant to ship this curated flow.
const CURATED_SAMPLES_ONLY = false;
const CURATED_SAMPLE_IDS = ["healthcare_standard", "banking_transactions"];
const VISIBLE_SAMPLE_DATASETS = CURATED_SAMPLES_ONLY
	? SAMPLE_DATASETS.filter((s) => CURATED_SAMPLE_IDS.includes(s.id))
	: SAMPLE_DATASETS;

// Filter bar options, in display order — only formats actually present among
// the visible samples get a chip, and counts stay in sync if samples are added.
const FORMAT_FILTER_ORDER: LocalDatasetFormat[] = ["csv", "excel", "json", "image", "dicom"];
const FORMAT_FILTER_OPTIONS = FORMAT_FILTER_ORDER.map((format) => ({
	value: format,
	label: FORMAT_LABEL[format],
	count: VISIBLE_SAMPLE_DATASETS.filter((s) => (s.format ?? "csv") === format).length,
})).filter((opt) => opt.count > 0);

// Pre-filled pipeline configs for specific samples, in the LIVE-FORM shape
// (flat string arrays for suppress/hashing_with_salt/encrypt/masking/quasi_identifiers,
// with per-column parameters split out into *_params objects) — this is the
// shape QuasiIdentifierSelector, Masking/CharacterSelector, and TechniquePreview
// all read/write, as opposed to the nested {categorical,numerical} shape Summary.tsx
// builds only at submit time. Applying the submit-time shape directly would make
// the on-screen selectors/preview misbehave when the user reviews before running.
const SAMPLE_PREFILLED_CONFIGS: Record<string, Record<string, unknown>> = {
	healthcare_standard: {
		operations: ["suppress", "hashing_with_salt", "encrypt", "masking", "SKALD"],
		k_anonymize: { k: 100 },
		suppression_limit: 0.1,
		pass: "no_bounds",
		quasi_identifiers: ["BloodGroup", "Age", "PINCode"],
		generalize: ["Age", "BloodGroup", "PINCode"],
		suppress: ["Name", "PhoneNumber"],
		hashing_with_salt: ["PatientID", "AadhaarNumber", "DoctorID"],
		encrypt: ["Email", "InsuranceID"],
		encrypt_params: {
			Email: { format_preserving: false },
			InsuranceID: { format_preserving: true },
		},
		masking: ["DateOfBirth"],
		masking_params: {
			DateOfBirth: { masking_char: "*", characters_to_mask: [6, 7, 9, 10] },
		},
		size: { Age: 2, PINCode: 2 },
	},
	banking_transactions: {
		operations: ["suppress", "hashing_with_salt", "masking", "SKALD"],
		k_anonymize: { k: 10 },
		suppression_limit: 0.01,
		pass: "no_bounds",
		quasi_identifiers: ["Amount", "Balance"],
		generalize: ["Amount", "Balance"],
		suppress: ["AccountNumber", "CustomerName", "MerchantName", "PhoneNumber"],
		hashing_with_salt: ["TransactionID", "AadhaarNumber", "PANNumber"],
		masking: ["TransactionDate"],
		masking_params: {
			TransactionDate: { masking_char: "*", characters_to_mask: [6, 7, 9, 10] },
		},
		size: { Amount: 2, Balance: 2 },
	},
};

const DOMAIN_COLOR: Record<string, "primary" | "success" | "warning" | "info" | "secondary"> = {
	Healthcare: "primary",
	Telangana: "success",
	Banking: "warning",
	Research: "info",
	Ecommerce: "secondary",
	Mobility: "info",
};

const LocalDataSelector = () => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);
	const values = useContext(FormValuesContext);
	const [dataSourceMode, setDataSourceMode] = useState<"upload" | "existing">(
		CURATED_SAMPLES_ONLY ? "existing" : "upload"
	);
	const [isSampleLoading, setIsSampleLoading] = useState(false);
	const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
	const [formatFilter, setFormatFilter] = useState<"all" | LocalDatasetFormat>("all");

	const datasetName = useSelector(getLocalDatasetName);
	const isDataLoaded = useSelector(getLocalDatasetIsLoaded);
	const error = useSelector(getLocalDatasetError);
	const previewRows = useSelector(getLocalDatasetPreviewRows);
	const datasetFormat = useSelector(getLocalDatasetFormat);
	const datasetSheets = useSelector(getLocalDatasetSheets);
	const [joinKeys, setJoinKeys] = useState<string[]>([]);
	const isMultiSheetExcel =
		datasetFormat === "excel" && (datasetSheets?.length ?? 0) > 1;
	const joinKeyOptions = isMultiSheetExcel ? unionColumns(datasetSheets!) : [];

	// Suggest columns common to every sheet as a starting point — the user can
	// change or clear this. The UI never joins the data itself; this selection
	// is only sent to the backend, which performs the join (falling back to its
	// own auto-detected key if none is selected here).
	useEffect(() => {
		if (isMultiSheetExcel) {
			const suggested = commonColumns(datasetSheets!);
			const initial = suggested.length ? [suggested[0]] : [];
			setJoinKeys(initial);
			form.change("join_keys", initial);
		} else {
			setJoinKeys([]);
			form.change("join_keys", undefined);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [datasetSheets, datasetFormat]);

	const handleJoinKeysChange = (keys: string[]) => {
		setJoinKeys(keys);
		form.change("join_keys", keys);
	};

	const applyLoadedData = (
		data: any[],
		fileName: string,
		format?: LocalDatasetFormat,
		sheets?: { name: string; rows: any[] }[],
		columnsOverride?: string[],
		columnTypesOverride?: Record<string, "int" | "float" | "string">
	) => {
		// A new dataset invalidates whatever technique config is in the form —
		// column names from the previous dataset match nothing here. Without this,
		// switching away from a pre-configured sample leaves `operations` populated
		// and the K-Anonymization step renders every technique section, all empty.
		resetTechniqueConfig(form, values);

		// Strip any recognised extension so the dataset name is always clean.
		//
		// The result becomes `data_type`, which every technique panel uses as the
		// FIRST SEGMENT of a final-form field path (`${data_type}.skald_image.…`).
		// final-form splits those paths on ".", so a surviving dot writes to a
		// nested object while `values[data_type]` reads a flat key — the write and
		// the read stop agreeing and no selection ever sticks. Hence: strip the
		// image extensions too, and flatten anything left over.
		const datasetNameWithoutExt = fileName
			.replace(/\.(csv|xlsx?|json|dcm|png|jpe?g|bmp|tiff?|webp)$/i, "")
			.replace(/\./g, "_");
		// Keep original extension in the stored filename (matters for blob upload)
		const normalizedFileName = fileName.includes(".")
			? fileName
			: `${fileName}.csv`;
		dispatch(
			setLocalDatasetMetadata({
				fileName: normalizedFileName,
				datasetName: datasetNameWithoutExt,
				rowCount: data.length,
				columnCount: (columnsOverride ?? Object.keys(data[0] || {})).length,
				previewRows: data.slice(0, PREVIEW_ROWS_COUNT),
				format,
				sheets,
			})
		);

		// For Excel, columnsOverride is the union of all sheets' columns so the
		// config can target any column; the UI does NOT join the data itself.
		const columns = columnsOverride ?? extractColumnNames(data);
		form.change("data_type", datasetNameWithoutExt);
		form.change("dataset_name", normalizedFileName);
		form.change(`${datasetNameWithoutExt}.insensitive_columns`, columns);
		dispatch(setDatasetColumns(columns));

		const columnTypes = columnTypesOverride ?? detectAllColumnTypes(data);
		dispatch(setDatasetColumnTypes(columnTypes));
	};

	const handleFileLoad = (
		data: any[],
		fileName: string,
		file: File,
		format: LocalDatasetFormat,
		sheets?: { name: string; rows: any[] }[]
	) => {
		localFileRef.file = file;

		if (format === "excel" && sheets && sheets.length > 0) {
			// Mirror the sample-selection excel branch: never join sheets in the
			// UI — just expose the union of columns/types across all of them.
			const previewSheets = sheets.map((s) => ({
				name: s.name,
				rows: s.rows.slice(0, PREVIEW_ROWS_COUNT),
			}));
			const columns = unionColumns(sheets);
			const columnTypes = columnTypesAcrossSheets(sheets);
			applyLoadedData(data, fileName, format, previewSheets, columns, columnTypes);
			return;
		}

		applyLoadedData(data, fileName, format);
	};

	const handleError = (errorMsg: string) => {
		dispatch(setLocalDatasetError(errorMsg));
	};

	// Apply a sample's pre-filled config (if one exists) to the live form —
	// top-level fields (operations) plus everything nested under the data type.
	const applyPrefilledSampleConfig = (sampleId: string, dataType: string) => {
		const config = SAMPLE_PREFILLED_CONFIGS[sampleId];
		if (!config) return;
		Object.entries(config).forEach(([key, value]) => {
			if (key === "operations") {
				form.change("operations", value);
			} else if (key === "k_anonymize") {
				// Elsewhere in the app this is always set at the leaf (`.k`), never
				// as a whole object — match that exactly.
				form.change(`${dataType}.k_anonymize.k`, (value as { k: number }).k);
			} else {
				form.change(`${dataType}.${key}`, value);
			}
		});
	};

	const handleSelectSample = async (sample: SampleDataset) => {
		setSelectedSampleId(sample.id);
		dispatch(setInputBlobUrl(sample.inputBlobUrl));
		dispatch(setOutputContainerUrl(OUTPUT_CONTAINER_URL));
		dispatch(setKeyVaultUrl(KEY_VAULT_URL));

		dispatch(clearLocalDataset());
		setIsSampleLoading(true);
		try {
			if (sample.format === "image") {
				// The enclave reads the encrypted copy from blob; this local fetch is
				// only so the user can see what they picked.
				const response = await fetch(sample.csvPath, { cache: "no-store" });
				if (!response.ok) throw new Error(`${response.status}`);
				const buf = await response.arrayBuffer();
				const fileName = sample.csvPath.split("/").pop() || `${sample.id}.png`;
				localFileRef.file = new File([buf], fileName, { type: "image/png" });
				applyLoadedData([{ file: fileName, size: buf.byteLength }], fileName, "image");
				setIsSampleLoading(false);
				return;
			}

			if (sample.format === "dicom") {
				const response = await fetch(sample.csvPath, { cache: "no-store" });
				if (!response.ok) throw new Error(`${response.status}`);
				const buf = await response.arrayBuffer();
				const { row } = readDicom(buf);
				const fileName = sample.csvPath.split("/").pop() || `${sample.id}.dcm`;
				localFileRef.file = new File([buf], fileName, { type: "application/dicom" });
				applyLoadedData([row], fileName, "dicom");
				setIsSampleLoading(false);
				return;
			}

			if (sample.format === "json") {
				const response = await fetch(sample.csvPath, { cache: "no-store" });
				if (!response.ok) throw new Error(`${response.status}`);
				const text = await response.text();
				const parsed = JSON.parse(text);
				const rows: any[] = Array.isArray(parsed)
					? parsed
					: (Object.values(parsed).find(
							(v) => Array.isArray(v) && v.length > 0 && typeof v[0] === "object"
						) as any[]) ?? [];
				const fileName = sample.csvPath.split("/").pop() || `${sample.id}.json`;
				localFileRef.file = new File([text], fileName, { type: "application/json" });
				applyLoadedData(rows, fileName, "json");
				setIsSampleLoading(false);
				return;
			}

			if (sample.format === "excel") {
				const response = await fetch(sample.csvPath, { cache: "no-store" });
				if (!response.ok) throw new Error(`${response.status}`);
				const buf = await response.arrayBuffer();
				const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
				// The UI never joins sheets — it only reads and previews each one.
				// The backend joins them (on a key selected below, or auto-detects
				// one as a fallback) before applying the config.
				const allSheets = readWorkbookSheets(wb);
				const previewSheets = allSheets.map((s) => ({
					name: s.name,
					rows: s.rows.slice(0, PREVIEW_ROWS_COUNT),
				}));
				const columns = unionColumns(allSheets);
				const columnTypes = columnTypesAcrossSheets(allSheets);
				const fileName = sample.csvPath.split("/").pop() || `${sample.id}.xlsx`;
				localFileRef.file = new File([buf], fileName, {
					type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
				});
				// `data` here only drives rowCount/previewRows fallback — the first
				// sheet stands in since we don't merge rows across sheets.
				applyLoadedData(
					allSheets[0]?.rows ?? [],
					fileName,
					"excel",
					previewSheets,
					columns,
					columnTypes
				);
				setIsSampleLoading(false);
				return;
			}

			const response = await fetch(sample.csvPath, { cache: "no-store" });
			if (!response.ok) throw new Error(`${response.status}`);
			const csvText = await response.text();
			Papa.parse(csvText, {
				header: true,
				skipEmptyLines: true,
				complete: (results) => {
					if (results.errors.length > 0 || !results.data?.length) {
						setIsSampleLoading(false);
						return;
					}
					localFileRef.file = new File([csvText], `${sample.id}.csv`, { type: "text/csv" });
					applyLoadedData(results.data as any[], `${sample.id}.csv`, "csv");
					applyPrefilledSampleConfig(sample.id, sample.id);
					setIsSampleLoading(false);
				},
				error: () => setIsSampleLoading(false),
			});
		} catch {
			setIsSampleLoading(false);
		}
	};

	useEffect(() => {
		dispatch(clearLocalDataset());
		setSelectedSampleId(null);
		if (dataSourceMode === "existing") {
			handleSelectSample(VISIBLE_SAMPLE_DATASETS[0]);
		} else {
			// Uploading your own file — the sample blob/key-vault/output URLs
			// don't correspond to this data, so don't leave them pre-filled.
			dispatch(setInputBlobUrl(""));
			dispatch(setOutputContainerUrl(""));
			dispatch(setKeyVaultUrl(""));
			// Drop the sample's technique config straight away, rather than waiting
			// for a file to be picked — otherwise the config step would still show
			// the sample's operations in the gap between switching and uploading.
			resetTechniqueConfig(form, values);
		}
	}, [dataSourceMode]);

	const handleNext = () => {
		if (dataSourceMode === "existing" && selectedSampleId) {
			dispatch(incrementByAmount(6));
		} else {
			dispatch(incrementByAmount(5));
		}
	};

	const handlePrevious = () => {
		if (values?.operations?.includes("dp")) {
			dispatch(incrementByAmount(2));
		} else {
			dispatch(decrement());
		}
	};

	const canProceed = isDataLoaded || Boolean(selectedSampleId);

	const filteredSampleDatasets =
		formatFilter === "all"
			? VISIBLE_SAMPLE_DATASETS
			: VISIBLE_SAMPLE_DATASETS.filter((s) => (s.format ?? "csv") === formatFilter);

	return (
		<>
			<CardHeader title="Upload Sample Data" />

			<div className="formComponent">
				<Box sx={{ mb: 2 }}>
					<Typography variant="subtitle1" sx={{ mb: 1, fontWeight: 600 }}>
						Choose Data Source
					</Typography>
					<RadioGroup
						value={dataSourceMode}
						onChange={(e) => setDataSourceMode(e.target.value as "upload" | "existing")}
					>
						<FormControlLabel
							value="upload"
							control={<Radio />}
							label={CURATED_SAMPLES_ONLY ? "Upload your own CSV" : "Upload sample data"}
						/>
						<FormControlLabel value="existing" control={<Radio />} label="Use existing sample data" />
					</RadioGroup>
				</Box>

				{dataSourceMode === "upload" && (
					<FileUploader
						onFileLoad={handleFileLoad}
						onError={handleError}
						allowedFormats={CURATED_SAMPLES_ONLY ? ["csv"] : undefined}
					/>
				)}

				{dataSourceMode === "existing" && (
					<Box>
						{isSampleLoading ? (
							<Box
								sx={{
									display: "grid",
									gridTemplateColumns: "repeat(3, 1fr)",
									gap: 1.5,
									"@media (max-width: 700px)": { gridTemplateColumns: "repeat(2, 1fr)" },
									"@media (max-width: 440px)": { gridTemplateColumns: "1fr" },
								}}
							>
								{Array.from({ length: 6 }).map((_, i) => (
									<Box
										key={i}
										sx={{ border: "1.5px solid #e0e0e0", borderRadius: 2, p: 1.5 }}
									>
										<Skeleton variant="text" width="65%" height={18} sx={{ mb: 0.5 }} />
										<Skeleton variant="rounded" width={58} height={18} sx={{ mb: 0.75, borderRadius: 10 }} />
										<Skeleton variant="text" width="92%" height={13} />
										<Skeleton variant="text" width="70%" height={13} />
									</Box>
								))}
							</Box>
						) : (
							<>
								<Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
									Select a dataset — the Data URLs page will be pre-filled automatically.
								</Typography>
								<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 2 }}>
									<Chip
										label={`All (${VISIBLE_SAMPLE_DATASETS.length})`}
										size="small"
										onClick={() => setFormatFilter("all")}
										color={formatFilter === "all" ? "primary" : "default"}
										variant={formatFilter === "all" ? "filled" : "outlined"}
									/>
									{FORMAT_FILTER_OPTIONS.map((opt) => (
										<Chip
											key={opt.value}
											label={`${opt.label} (${opt.count})`}
											size="small"
											onClick={() => setFormatFilter(opt.value)}
											color={formatFilter === opt.value ? "primary" : "default"}
											variant={formatFilter === opt.value ? "filled" : "outlined"}
										/>
									))}
								</Box>

								<Box
									sx={{
										display: "grid",
										gridTemplateColumns: "repeat(3, 1fr)",
										gap: 1.5,
										"@media (max-width: 700px)": { gridTemplateColumns: "repeat(2, 1fr)" },
										"@media (max-width: 440px)": { gridTemplateColumns: "1fr" },
									}}
								>
									{filteredSampleDatasets.map((sample) => {
										const selected = selectedSampleId === sample.id;
										return (
											<Box
												key={sample.id}
												onClick={() => handleSelectSample(sample)}
												sx={{
													border: selected
														? `2px solid ${isDark ? "#2dd4a7" : "#4f46e5"}`
														: `1.5px solid ${isDark ? "rgba(28,42,62,0.8)" : "#e0e0e0"}`,
													borderRadius: 2,
													p: 1.5,
													cursor: "pointer",
													background: selected
														? (isDark ? "rgba(45,212,167,0.10)" : "#eef2ff")
														: (isDark ? "rgba(14,20,32,0.55)" : "#fff"),
													boxShadow: selected
														? (isDark ? "0 2px 14px rgba(45,212,167,0.2)" : "0 2px 14px rgba(79,70,229,0.2)")
														: (isDark ? "0 1px 3px rgba(0,0,0,0.2)" : "0 1px 3px rgba(0,0,0,0.08)"),
													transform: selected ? "translateY(-2px)" : "translateY(0)",
													transition: "border-color 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease",
													willChange: "border-color, background-color, box-shadow, transform",
													"&:hover": {
														borderColor: isDark ? "#2dd4a7" : "#4f46e5",
														background: selected
															? (isDark ? "rgba(45,212,167,0.12)" : "#e0e7ff")
															: (isDark ? "rgba(45,212,167,0.05)" : "#f8faff"),
														boxShadow: selected
															? (isDark ? "0 2px 14px rgba(45,212,167,0.22)" : "0 2px 14px rgba(79,70,229,0.22)")
															: (isDark ? "0 2px 10px rgba(45,212,167,0.12)" : "0 2px 10px rgba(79,70,229,0.12)"),
														transform: "translateY(-2px)",
													},
													"&:active": {
														transform: "translateY(0)",
													},
												}}
											>
												<Typography
													variant="subtitle2"
													fontWeight={600}
													sx={{ fontSize: "0.82rem", mb: 0.5 }}
												>
													{sample.name}
												</Typography>
												<Box sx={{ display: "flex", gap: 0.5, mb: 0.75, flexWrap: "wrap" }}>
													<Chip
														label={sample.domain}
														size="small"
														color={DOMAIN_COLOR[sample.domain] ?? "default"}
														sx={{ height: 18, fontSize: "0.68rem" }}
													/>
													<Chip
														label={FORMAT_LABEL[sample.format ?? "csv"]}
														size="small"
														variant="outlined"
														sx={{ height: 18, fontSize: "0.68rem" }}
													/>
												</Box>
												<Typography
													variant="caption"
													color="text.secondary"
													display="block"
													sx={{ lineHeight: 1.35 }}
												>
													{sample.description}
												</Typography>
											</Box>
										);
									})}
								</Box>

								{selectedSampleId && (
									<Alert severity="success" sx={{ mt: 2 }}>
										<strong>
											{VISIBLE_SAMPLE_DATASETS.find((s) => s.id === selectedSampleId)?.name}
										</strong>{" "}
										selected — Data URLs will be pre-filled on the next page.
									</Alert>
								)}
							</>
						)}
					</Box>
				)}

				{error && (
					<Alert severity="error" sx={{ mt: 2 }}>
						{error}
					</Alert>
				)}

				{isDataLoaded && previewRows.length > 0 && (
					<Container maxWidth="xl" sx={{ mt: 4 }}>
						<Typography variant="h6" sx={{ mb: 2 }}>
							Dataset Preview: {datasetName}
						</Typography>
						{datasetFormat === "image" ? (
							// An image has no rows to tabulate — show the picture itself.
							<ImagePreview caption="Selected image — rendered locally, never uploaded from the browser" />
						) : (
							<DatasetPreview
								format={datasetFormat}
								rows={previewRows}
								sheets={datasetSheets}
							/>
						)}

						{isMultiSheetExcel && (
							<Box sx={{ mt: 2, maxWidth: 480 }}>
								<Autocomplete
									multiple
									size="small"
									options={joinKeyOptions}
									value={joinKeys}
									onChange={(_e, value) => handleJoinKeysChange(value)}
									renderInput={(params) => (
										<TextField
											{...params}
											label="Join key(s) across sheets"
											placeholder="Select column(s)"
											helperText="These sheets will be joined by the backend on the selected column(s). Leave empty to let the backend auto-detect a key."
										/>
									)}
									renderTags={(value, getTagProps) =>
										value.map((option, index) => (
											<Chip
												size="small"
												label={option}
												{...getTagProps({ index })}
											/>
										))
									}
								/>
							</Box>
						)}
					</Container>
				)}

				<div className="buttons">
					<CustomButton startIcon={<ArrowBackIcon />} onClick={handlePrevious}>
						Previous
					</CustomButton>
					<CustomButton
						onClick={handleNext}
						endIcon={<ArrowForwardIcon />}
						disabled={!canProceed}
					>
						Next
					</CustomButton>
				</div>
			</div>
		</>
	);
};

export default LocalDataSelector;

import { useContext, useEffect, useMemo, useState } from "react";
import { useTheme } from "@mui/material/styles";
import { useDispatch, useSelector } from "react-redux";
import {
	Alert,
	Autocomplete,
	Box,
	Button,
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
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import CloudQueueIcon from "@mui/icons-material/CloudQueue";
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
import {
	setDirectUploadEnabled,
	resetDirectUpload,
} from "@/store/directUpload/directUploadSlice";
import { direct_upload } from "@/environments/environments";
import { previewCsvHead, previewJsonHead, formatEstimatedRows } from "@/utils/headPreview";
import { formatFileSize } from "@/utils/fileUtils";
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
	/**
	 * Which DP query this sample is pre-configured to demonstrate. Anonymisation
	 * samples never set this — the card badge it drives only makes sense once a
	 * dataset is tied to one specific query, which is true of every DP sample and
	 * true of none of the others.
	 */
	dpQuery?: "mean" | "histogram" | "kmeans";
}

/** Badge text and colour for a DP sample's query, keyed the same as dpQuery. */
const DP_QUERY_BADGE: Record<
	NonNullable<SampleDataset["dpQuery"]>,
	{ label: string; color: "primary" | "secondary" | "info" }
> = {
	mean: { label: "Private Mean Query", color: "primary" },
	histogram: { label: "Private Histogram Query", color: "info" },
	kmeans: { label: "Private K-Means Query", color: "secondary" },
};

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
		description: "Portable AP chest DX with patient, physician and institution tags populated. Tests: tag de-identification on a large single-frame image.",
		domain: "Healthcare",
		csvPath: "/samples/chest_xray_burned_in_sample_2_c4d30fff-ff30-4.dcm",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/chest_xray_burned_in_sample_2_c4d30fff-ff30-4.dcm.enc",
		format: "dicom",
	},
	{
		id: "haryana_grievance",
		name: "Haryana — Citizen Grievances (Jansamvaad)",
		description: "Citizen grievance records with a free-text complaint field containing embedded names and addresses. Tests: Free Text Anonymization.",
		domain: "Haryana",
		csvPath: "/samples/haryana_grievance.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/haryana_grievance.csv.enc",
	},
];

// Curated build mode: restrict the Data step to a fixed set of pre-configured
// samples and hide the generic upload option entirely. Off by default so the
// full dev/test experience (all samples + all upload formats) is unaffected —
// flip to true only in the build meant to ship this curated flow.
const CURATED_SAMPLES_ONLY = false;
const CURATED_SAMPLE_IDS = ["healthcare_standard", "banking_transactions"];
const VISIBLE_ANONYMISATION_SAMPLES = CURATED_SAMPLES_ONLY
	? SAMPLE_DATASETS.filter((s) => CURATED_SAMPLE_IDS.includes(s.id))
	: SAMPLE_DATASETS;

// Filter bar options, in display order — only formats actually present among
// the visible samples get a chip, and counts stay in sync if samples are added.
const FORMAT_FILTER_ORDER: LocalDatasetFormat[] = ["csv", "excel", "json", "image", "dicom"];
const buildFormatFilterOptions = (samples: SampleDataset[]) =>
	FORMAT_FILTER_ORDER.map((format) => ({
		value: format,
		label: FORMAT_LABEL[format],
		count: samples.filter((s) => (s.format ?? "csv") === format).length,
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

// ─── Differential privacy samples ───────────────────────────────────────────────
//
// The DP flow gets its OWN sample list — one dataset per query it demonstrates,
// each shaped so the query has something to show: consumption with a real spread
// for the mean, four genuine size/value bands for k-means, and mass in all nine
// bins for the histogram.
//
// It cannot share the anonymisation catalogue above, because those samples exist
// to exercise suppression / hashing / k-anonymity and their pre-filled configs
// set `operations` to the anonymisation techniques. Applying one in the DP flow
// overwrote `operations: ["dp"]` — and "dp" is the ONLY thing that marks the
// flow, so SwitchComponent then rendered K-Anonymization instead of the DP
// pages. That is the bug this split fixes; applyPrefilledSampleConfig also
// refuses the write now, so no future sample can reintroduce it.
//
// `id` doubles as the dataset name the enclave sees (handleSelectSample loads
// the sample as `${id}.csv`) and as the `data_type` the config is keyed by, so
// it must stay equal to the CSV's basename. Plaintext masters live in data/csv/,
// the ten-row previews the browser fetches in public/samples/, and the Fernet
// tokens the enclave reads in data/encrypted/ — see tools/encrypt-sample.py.
const DP_SAMPLE_DATASETS: SampleDataset[] = [
	{
		id: "water_connections",
		name: "Mean — Water Consumption",
		dpQuery: "mean",
		description: "Municipal water connections with monthly consumption in kilolitres. Demonstrates: DP mean with Laplace noise and the epsilon slider.",
		domain: "Municipal",
		csvPath: "/samples/water_connections.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/water_connections.csv.enc",
	},
	{
		id: "bus_trips",
		name: "Histogram — Trip Duration",
		dpQuery: "histogram",
		description: "City bus trips by duration, across nine 20-minute bins from 0 to 180. Demonstrates: DP histogram, true bins against noisy bins.",
		domain: "Mobility",
		csvPath: "/samples/bus_trips.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/bus_trips.csv.enc",
	},
	{
		id: "property_assessments",
		name: "K-Means — Property Profiles",
		dpQuery: "kmeans",
		description: "Property tax assessments in four size and rental-value bands. Demonstrates: DP k-means — four representative property profiles.",
		domain: "Municipal",
		csvPath: "/samples/property_assessments.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/property_assessments.csv.enc",
	},
];

// DP pre-fills, in the LIVE-FORM shape DPLevelSelector and DPForm read: `level`
// plus a `queries` array. Deliberately no `operations` key — the DP flow owns
// `operations` and a sample must not touch it.
//
// The k-means `bounds` and `n_public` here are domain figures, not measurements:
// 0-8000 sqft and 0-4,000,000 rupees are ranges a municipal schedule would
// publish, and 50000 is a rounded stand-in for a file that actually holds 48,732
// rows. Both values are echoed into the result, so a figure computed from the
// data would publish the data — which is why nothing in this flow derives them.
const DP_SAMPLE_PREFILLED_CONFIGS: Record<string, Record<string, unknown>> = {
	water_connections: {
		level: "item",
		queries: [
			{
				query: "mean",
				attribute: "monthly_consumption_kl",
				epsilon: 1.0,
				min_value: 0,
				max_value: 300,
			},
		],
	},
	bus_trips: {
		level: "item",
		queries: [
			{
				query: "histogram",
				attribute: "trip_duration_min",
				epsilon: 1.0,
				U: 0,
				V: 180,
				bins: 9,
				min_value: 0,
				max_value: 180,
			},
		],
	},
	property_assessments: {
		level: "item",
		queries: [
			{
				query: "kmeans",
				attributes: ["built_up_area_sqft", "annual_rental_value_inr"],
				bounds: {
					built_up_area_sqft: { min: 0, max: 8000 },
					annual_rental_value_inr: { min: 0, max: 4000000 },
				},
				K: 4,
				epsilon: 1.0,
				n_public: 50000,
				grid_method: "rugnik",
				n_init: 10,
				max_iter: 30,
				seed: 42,
				negative_weight_policy: "floor",
			},
		],
	},
};

type DataSourceMode = "upload" | "existing" | "direct";

/**
 * The data-source chooser, phrased as the user's own situation rather than as
 * the mechanism behind it.
 *
 * The mode ids are unchanged — every branch below, and the step arithmetic in
 * handleNext, still keys off them:
 *
 *   direct    the file itself goes to the enclave, encrypted in this browser
 *   upload    a local file is read for its COLUMNS only; the real data stays in
 *             cloud storage and its URLs are collected two steps later
 *   existing  a pre-encrypted sample already sitting in our own blob container
 *
 * "Upload sample CSV" vs "Upload CSV to the enclave" asked the user to tell two
 * uploads apart by their destination — a distinction that only means something
 * once you already know how the pipeline is wired. Where the data lives is a
 * question they can answer without knowing any of that.
 */
const DATA_SOURCE_OPTIONS: { value: DataSourceMode; label: string; helper: string }[] = [
	{
		value: "direct",
		label: "I have data in my local",
		helper:
			"Your file is encrypted in this browser and sent straight to the secure envvironment. Nothing is stored in the cloud, and the result comes back only to this tab.",
	},
	{
		value: "upload",
		label: "I have data on cloud",
		helper:
			"Upload a sample to go ahead — we read its column names so you can configure the pipeline. The real data stays in your cloud storage; the secure environment reads it from there, and you will be asked for those links later.",
	},
	{
		value: "existing",
		label: "I want to explore the platform, I do not have data",
		helper:
			"Start from one of our pre-configured sample datasets. Nothing of yours is uploaded.",
	},
];

// Every input the blob flow accepts, the direct flow accepts too.
//
// This was CSV-only on the grounds that "the enclave pipeline assumes tabular
// rows" — true of SKALD, but the enclave has three other applications that do
// not: skald-image, skald-dicom, and the multi-sheet Excel join. The blob flow
// already routes to all of them (see SAMPLE_DATASETS), and the upload transport
// itself is format-agnostic: it chunks and encrypts bytes, and passes `format`
// straight through to /upload/init. The restriction was in this array alone.
const DIRECT_FORMATS: LocalDatasetFormat[] = ["csv", "json", "excel", "dicom", "image"];

const DIRECT_EXTENSIONS: Record<string, string> = {
	csv: ".csv",
	json: ".json",
	excel: ".xlsx,.xls",
	dicom: ".dcm",
	image: ".png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp",
};

const DIRECT_ACCEPT = DIRECT_FORMATS.map((f) => DIRECT_EXTENSIONS[f]).join(",");

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"];

// The biggest file the local option can take, across all formats. Two separate
// limits apply and the smaller wins: the per-format cap, and the transport's
// chunkSize x maxChunks. Quote whichever actually binds rather than the headline
// transport number, which no format can reach.
const LARGEST_DIRECT_UPLOAD = Math.min(
	Math.max(...DIRECT_FORMATS.map((f) => direct_upload.maxBytesByFormat[f] ?? 0)),
	direct_upload.chunkSize * direct_upload.maxChunks
);

function detectFormat(fileName: string): LocalDatasetFormat | null {
	const ext = fileName.toLowerCase().split(".").pop() ?? "";
	if (ext === "csv") return "csv";
	if (ext === "json") return "json";
	if (ext === "xlsx" || ext === "xls") return "excel";
	if (ext === "dcm") return "dicom";
	if (IMAGE_EXTENSIONS.includes(ext)) return "image";
	return null;
}

const DOMAIN_COLOR: Record<string, "primary" | "success" | "warning" | "info" | "secondary"> = {
	Healthcare: "primary",
	Telangana: "success",
	Banking: "warning",
	Research: "info",
	Ecommerce: "secondary",
	Mobility: "info",
	Haryana: "warning",
	Municipal: "success",
};

const LocalDataSelector = () => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);
	const values = useContext(FormValuesContext);
	const [dataSourceMode, setDataSourceMode] = useState<DataSourceMode>(
		CURATED_SAMPLES_ONLY ? "existing" : "upload"
	);
	const [isSampleLoading, setIsSampleLoading] = useState(false);
	const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
	const [formatFilter, setFormatFilter] = useState<"all" | LocalDatasetFormat>("all");

	// "dp" in `operations` is what identifies the DP flow — set on the Option
	// page, before any dataset exists. It decides which sample catalogue and
	// which pre-fill shape this step offers.
	const isDPFlow = Boolean(
		Array.isArray(values?.operations) && values.operations.includes("dp")
	);
	const visibleSampleDatasets = useMemo(
		() => (isDPFlow ? DP_SAMPLE_DATASETS : VISIBLE_ANONYMISATION_SAMPLES),
		[isDPFlow]
	);
	const formatFilterOptions = useMemo(
		() => buildFormatFilterOptions(visibleSampleDatasets),
		[visibleSampleDatasets]
	);

	/**
	 * The DP flow cannot use direct upload yet.
	 *
	 * A direct-upload run finishes through the enclave's _write_direct_status(),
	 * which replaces status.json wholesale with {status, application, outputs:
	 * {direct}} — discarding the DP application's query result, plots and all. The
	 * UI half is broken to match: outputPage checks isDirectFlow BEFORE the DP
	 * flow, so such a run renders DirectOutput (a download-your-file view) and
	 * never reaches DPOutput. A DP query has no file to download, so the user
	 * would land on an empty page having configured a whole query.
	 *
	 * Both halves need a pass before this can be offered. Until then the option is
	 * hidden rather than left to produce a run with no visible result — cloud and
	 * sample data both go through the blob path, which works.
	 */
	const dataSourceOptions = useMemo(
		() => (isDPFlow ? DATA_SOURCE_OPTIONS.filter((o) => o.value !== "direct") : DATA_SOURCE_OPTIONS),
		[isDPFlow]
	);

	// Belt and braces: if the flow changes under a chosen mode that is no longer
	// offered, fall back to the cloud path rather than submitting a direct run.
	useEffect(() => {
		if (isDPFlow && dataSourceMode === "direct") setDataSourceMode("upload");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isDPFlow, dataSourceMode]);
	const [directFileInfo, setDirectFileInfo] = useState<{
		name: string;
		size: number;
		estimatedRows: number | null;
		exactRows: boolean;
	} | null>(null);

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
		columnTypesOverride?: Record<string, "int" | "float" | "string">,
		// Direct upload previews from a head slice, so `data` holds only the
		// preview rows and the real row count has to be supplied separately.
		rowCountOverride?: number | null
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
				rowCount: rowCountOverride ?? data.length,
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
	//
	// The catalogue is chosen by flow: the same dataset id carries a DP config
	// (level + queries) in the DP flow and an anonymisation config (operations +
	// per-column technique lists) otherwise.
	const applyPrefilledSampleConfig = (sampleId: string, dataType: string) => {
		const config = isDPFlow
			? DP_SAMPLE_PREFILLED_CONFIGS[sampleId]
			: SAMPLE_PREFILLED_CONFIGS[sampleId];
		if (!config) return;
		Object.entries(config).forEach(([key, value]) => {
			if (key === "operations") {
				// A sample configures techniques; it does not get to change which
				// FLOW we are in. Writing an anonymisation sample's `operations`
				// here dropped "dp" and sent the DP flow to the K-Anonymization
				// step right after data selection.
				if (isDPFlow) return;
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

	/**
	 * Direct upload: the whole file goes to the enclave, encrypted in the browser.
	 *
	 * We only take the File handle and a head-slice preview here — the file is NOT
	 * parsed in full (see utils/headPreview.ts), and it is NOT uploaded yet. The
	 * upload runs at the Encryption step, because the TEE public key we encrypt to
	 * only exists once attestation has verified, which happens two steps later.
	 * That is the correct trust ordering, not just a workaround: never encrypt to
	 * a key you have not attested.
	 */
	const handleDirectFileSelect = async (file: File) => {
		dispatch(clearLocalDataset());
		setDirectFileInfo(null);

		const format = detectFormat(file.name);
		if (!format || !DIRECT_FORMATS.includes(format)) {
			const accepted = DIRECT_FORMATS.map((f) => FORMAT_LABEL[f] ?? f.toUpperCase());
			dispatch(
				setLocalDatasetError(
					`Unsupported file type. Direct upload accepts ${
						accepted.length === 1
							? accepted[0]
							: `${accepted.slice(0, -1).join(", ")} or ${accepted[accepted.length - 1]}`
					}.`
				)
			);
			return;
		}

		const maxBytes = direct_upload.maxBytesByFormat[format];
		if (file.size > maxBytes) {
			dispatch(
				setLocalDatasetError(
					`This file is ${formatFileSize(file.size)}, over the ${formatFileSize(
						maxBytes
					)} limit for ${format.toUpperCase()} direct upload.`
				)
			);
			return;
		}
		if (file.size === 0) {
			dispatch(setLocalDatasetError("This file is empty."));
			return;
		}
		// The enclave caps an upload at maxChunks, so the largest sendable file is
		// chunkSize * maxChunks. Name both numbers: the previous message stated the
		// limit without the values that produce it, which is useless once the chunk
		// size has been overridden for testing.
		const neededChunks = Math.ceil(file.size / direct_upload.chunkSize);
		if (neededChunks > direct_upload.maxChunks) {
			const maxFile = direct_upload.chunkSize * direct_upload.maxChunks;
			dispatch(
				setLocalDatasetError(
					`This file is ${formatFileSize(file.size)} and would need ${neededChunks} chunks of ` +
						`${formatFileSize(direct_upload.chunkSize)}, but the secure environment accepts at most ` +
						`${direct_upload.maxChunks} — a ${formatFileSize(maxFile)} limit at this chunk size.`
				)
			);
			return;
		}

		setIsSampleLoading(true);
		try {
			localFileRef.file = file;
			dispatch(resetDirectUpload());
			dispatch(setDirectUploadEnabled(true));

			if (format === "csv" || format === "json") {
				const preview =
					format === "csv"
						? await previewCsvHead(file, direct_upload.previewBytes, PREVIEW_ROWS_COUNT)
						: await previewJsonHead(file, direct_upload.previewBytes, PREVIEW_ROWS_COUNT);

				if (!preview.rows.length) {
					throw new Error("No readable records were found at the start of this file.");
				}
				applyLoadedData(
					preview.rows,
					file.name,
					format,
					undefined,
					preview.columns,
					undefined,
					preview.estimatedRowCount
				);
				setDirectFileInfo({
					name: file.name,
					size: file.size,
					estimatedRows: preview.estimatedRowCount,
					exactRows: file.size <= direct_upload.previewBytes,
				});
			} else if (format === "excel") {
				// No meaningful head-slice preview for a zip container — read it whole,
				// which is why the Excel cap is much lower than CSV/JSON.
				const buf = await file.arrayBuffer();
				const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
				const allSheets = readWorkbookSheets(wb);
				const previewSheets = allSheets.map((s) => ({
					name: s.name,
					rows: s.rows.slice(0, PREVIEW_ROWS_COUNT),
				}));
				applyLoadedData(
					allSheets[0]?.rows ?? [],
					file.name,
					"excel",
					previewSheets,
					unionColumns(allSheets),
					columnTypesAcrossSheets(allSheets)
				);
				setDirectFileInfo({
					name: file.name,
					size: file.size,
					estimatedRows: allSheets[0]?.rows.length ?? null,
					exactRows: true,
				});
			} else if (format === "dicom") {
				const buf = await file.arrayBuffer();
				const { row } = readDicom(buf);
				applyLoadedData([row], file.name, "dicom");
				setDirectFileInfo({ name: file.name, size: file.size, estimatedRows: 1, exactRows: true });
			} else {
				// An image has no records to parse or preview as rows. ImagePreview
				// renders it from localFileRef, so the single descriptive row here is
				// only what applyLoadedData needs to register the dataset — and it must
				// not be read as data.
				applyLoadedData([{ file: file.name, size: file.size }], file.name, "image");
				setDirectFileInfo({ name: file.name, size: file.size, estimatedRows: null, exactRows: true });
			}

			// Nothing about this run touches Azure Blob — not the input, and not the
			// output, which comes back encrypted to a key only this browser holds.
			dispatch(setInputBlobUrl(""));
			dispatch(setOutputContainerUrl(""));
			dispatch(setKeyVaultUrl(""));
		} catch (e) {
			localFileRef.file = null;
			dispatch(resetDirectUpload());
			dispatch(
				setLocalDatasetError(
					e instanceof Error ? e.message : "Could not read the start of this file."
				)
			);
		} finally {
			setIsSampleLoading(false);
		}
	};

	useEffect(() => {
		dispatch(clearLocalDataset());
		setSelectedSampleId(null);
		setDirectFileInfo(null);
		dispatch(resetDirectUpload());
		if (dataSourceMode === "existing" && visibleSampleDatasets.length > 0) {
			handleSelectSample(visibleSampleDatasets[0]);
		} else if (dataSourceMode !== "existing") {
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
		// Direct upload supplies its own input reference and needs no output
		// container or key vault, so the Data URLs step (5) has nothing to ask for.
		if (dataSourceMode === "direct" || (dataSourceMode === "existing" && selectedSampleId)) {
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

	const canProceed =
		dataSourceMode === "direct"
			? isDataLoaded && Boolean(directFileInfo)
			: isDataLoaded || Boolean(selectedSampleId);

	const filteredSampleDatasets =
		formatFilter === "all"
			? visibleSampleDatasets
			: visibleSampleDatasets.filter((s) => (s.format ?? "csv") === formatFilter);

	return (
		<>
			<CardHeader title="Where is your data?" />

			<div className="formComponent">
				<Box sx={{ mb: 2 }}>
					<RadioGroup
						value={dataSourceMode}
						onChange={(e) => setDataSourceMode(e.target.value as DataSourceMode)}
					>
						{dataSourceOptions.map((option) => (
							<FormControlLabel
								key={option.value}
								value={option.value}
								control={<Radio />}
								sx={{ alignItems: "flex-start", mb: 0.75, "& .MuiRadio-root": { pt: 0.5 } }}
								label={
									<Box sx={{ py: 0.25 }}>
										<Typography variant="body2" component="span" fontWeight={600}>
											{option.label}
										</Typography>
										<Typography
											variant="caption"
											color="text.secondary"
											sx={{ display: "block", lineHeight: 1.35 }}
										>
											{option.helper}
										</Typography>
									</Box>
								}
							/>
						))}
					</RadioGroup>
					<Alert severity="info" icon={<CloudQueueIcon fontSize="inherit" />} sx={{ mt: 1.5 }}>
						<strong>For very large datasets use the cloud option.</strong> A local upload is
						encrypted and chunked in this browser, so it is capped at{" "}
						{formatFileSize(LARGEST_DIRECT_UPLOAD)} — and less for some formats. Data already
						in cloud storage is read by the secure environment itself and has no such limit.
					</Alert>
				</Box>

				{dataSourceMode === "upload" && (
					<FileUploader onFileLoad={handleFileLoad} onError={handleError} />
				)}

				{dataSourceMode === "direct" && (
					<Box>
						<Box
							sx={{
								border: "1.5px dashed",
								borderColor: isDark ? "rgba(45,212,167,0.45)" : "#c7d2fe",
								borderRadius: 2,
								p: 3,
								textAlign: "center",
								background: isDark ? "rgba(14,20,32,0.55)" : "#f8faff",
							}}
						>
							<Button
								variant="contained"
								component="label"
								startIcon={<CloudUploadIcon />}
								disabled={isSampleLoading}
							>
								{isSampleLoading ? "Reading…" : "Choose dataset file"}
								<input
									type="file"
									hidden
									accept={DIRECT_ACCEPT}
									onChange={(e) => {
										const file = e.target.files?.[0];
										// Reset so re-picking the same file fires onChange again.
										e.target.value = "";
										if (file) void handleDirectFileSelect(file);
									}}
								/>
							</Button>
							<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1.5 }}>
								{DIRECT_FORMATS.map(
									(f) =>
										`${FORMAT_LABEL[f] ?? f.toUpperCase()} ${formatFileSize(
											direct_upload.maxBytesByFormat[f]
										)}`
								).join(" · ")}
							</Typography>
						</Box>

						{directFileInfo && (
							<Alert severity="success" sx={{ mt: 2 }}>
								<strong>{directFileInfo.name}</strong> ({formatFileSize(directFileInfo.size)})
								{directFileInfo.estimatedRows !== null && (
									<>
										{" · "}
										{formatEstimatedRows(directFileInfo.estimatedRows, directFileInfo.exactRows)} rows
									</>
								)}
								<Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
									{/* Only CSV and JSON preview from a head slice. Excel is a zip
									    container and DICOM/image have a single header to parse, so
									    those are read whole — claiming otherwise would be false. */}
									{datasetFormat === "csv" || datasetFormat === "json"
										? `Only the first ${formatFileSize(
												direct_upload.previewBytes
										  )} was read for this preview. `
										: ""}
									The file is encrypted and uploaded at the Encryption step, once the
									secure environment has been attested.
								</Typography>
							</Alert>
						)}

						<Alert severity="info" sx={{ mt: 2 }}>
							The anonymised result is encrypted with a key that never leaves this browser and
							is kept only long enough for you to download it.{" "}
							<strong>Download it before closing this tab</strong> — it cannot be recovered
							afterwards.
						</Alert>
					</Box>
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
									{isDPFlow
										? "Select a dataset — each one comes pre-configured to demonstrate one differentially private query."
										: "Select a dataset — the Data URLs page will be pre-filled automatically."}
								</Typography>
								{/* One format means one chip plus "All", which says nothing. */}
								{formatFilterOptions.length > 1 && (
									<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 2 }}>
										<Chip
											label={`All (${visibleSampleDatasets.length})`}
											size="small"
											onClick={() => setFormatFilter("all")}
											color={formatFilter === "all" ? "primary" : "default"}
											variant={formatFilter === "all" ? "filled" : "outlined"}
										/>
										{formatFilterOptions.map((opt) => (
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
								)}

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
													{sample.dpQuery && (
														<Chip
															label={DP_QUERY_BADGE[sample.dpQuery].label}
															size="small"
															color={DP_QUERY_BADGE[sample.dpQuery].color}
															sx={{ height: 18, fontSize: "0.68rem", fontWeight: 600 }}
														/>
													)}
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
											{visibleSampleDatasets.find((s) => s.id === selectedSampleId)?.name}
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

				{/*
				 * DICOM is excluded on purpose. Its "preview rows" are a single row of
				 * ~30 tag keywords, which renders as one very wide, one-row table that
				 * has to be scrolled sideways to read and tells the user nothing they
				 * are being asked to decide here. The tags get a proper viewer on the
				 * config step — image alongside values — which is where they matter.
				 */}
				{isDataLoaded && previewRows.length > 0 && datasetFormat !== "dicom" && (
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

import { ReactElement, ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "@mui/material/styles";
import { useDispatch, useSelector } from "react-redux";
import {
	Alert,
	Autocomplete,
	Box,
	Button,
	CardHeader,
	Chip,
	CircularProgress,
	Container,
	Skeleton,
	TextField,
	Typography,
} from "@mui/material";
import { createFilterOptions } from "@mui/material/Autocomplete";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import CloudQueueIcon from "@mui/icons-material/CloudQueue";
import InsertDriveFileOutlinedIcon from "@mui/icons-material/InsertDriveFileOutlined";
import DatasetOutlinedIcon from "@mui/icons-material/DatasetOutlined";
import TableRowsOutlinedIcon from "@mui/icons-material/TableRowsOutlined";
import GridOnOutlinedIcon from "@mui/icons-material/GridOnOutlined";
import DataObjectIcon from "@mui/icons-material/DataObject";
import MonitorHeartOutlinedIcon from "@mui/icons-material/MonitorHeartOutlined";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import LocalHospitalOutlinedIcon from "@mui/icons-material/LocalHospitalOutlined";
import LocalGroceryStoreOutlinedIcon from "@mui/icons-material/LocalGroceryStoreOutlined";
import SupportAgentOutlinedIcon from "@mui/icons-material/SupportAgentOutlined";
import AccountBalanceOutlinedIcon from "@mui/icons-material/AccountBalanceOutlined";
import DirectionsCarOutlinedIcon from "@mui/icons-material/DirectionsCarOutlined";
import ScienceOutlinedIcon from "@mui/icons-material/ScienceOutlined";
import ShoppingCartOutlinedIcon from "@mui/icons-material/ShoppingCartOutlined";
import ApartmentOutlinedIcon from "@mui/icons-material/ApartmentOutlined";
import FolderOutlinedIcon from "@mui/icons-material/FolderOutlined";
import DriveFolderUploadOutlinedIcon from "@mui/icons-material/DriveFolderUploadOutlined";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import FileUploader from "@/components/ReusableComponents/FileUploader/FileUploader";
import FileOrFolderSwitch, {
	type FileOrFolder,
} from "@/components/ReusableComponents/FileOrFolderSwitch/FileOrFolderSwitch";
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
	getLocalDatasetFolder,
	setLocalDatasetFolder,
	LocalDatasetFormat,
} from "@/store/localDataset/localDatasetSlice";
import { localFileRef } from "@/store/localDataset/localFileRef";
import {
	FHIR_WRAP_LIMIT,
	NDJSON_NOT_FHIR,
	isNdjsonName,
	wrapNonBundleFhirFile,
	type FhirWrap,
} from "@/utils/fhirDetect";
import {
	setInputBlobUrl,
	setOutputContainerUrl,
	setKeyVaultUrl,
	setInputIsFolder,
	getInputIsFolder,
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
import { readDicomRow } from "@/utils/dicom";
import {
	readWorkbookSheets,
	unionColumns,
	commonColumns,
	columnTypesAcrossSheets,
} from "@/utils/joinSheets";
import {
	buildTarBundle,
	collectFolder,
	detectDatasetFormat,
	type FolderEntry,
	type FolderSelection,
} from "@/utils/folderBundle";
import { summariseFolderRecords, type FolderRecordSummary } from "@/utils/folderRecords";
import "../styles.scss";

// Human-readable label for the sample's input type (defaults to CSV).
const FORMAT_LABEL: Record<string, string> = {
	csv: "CSV",
	json: "JSON",
	excel: "Excel",
	dicom: "DICOM",
	image: "Image",
};

/**
 * A mark and a colour per input type.
 *
 * In a list of twelve rows the format is the thing being compared most often —
 * "which of these is the Excel one" — and an outlined chip reading EXCEL among
 * outlined chips reading CSV, JSON and DICOM has to be read word by word. A
 * shape and a hue are recognised before the word is.
 */
const FORMAT_META: Record<string, { icon: ReactNode; color: string }> = {
	csv: { icon: <TableRowsOutlinedIcon />, color: "#2563eb" },
	excel: { icon: <GridOnOutlinedIcon />, color: "#15803d" },
	json: { icon: <DataObjectIcon />, color: "#7c3aed" },
	dicom: { icon: <MonitorHeartOutlinedIcon />, color: "#dc2626" },
	image: { icon: <ImageOutlinedIcon />, color: "#ea580c" },
};

const formatMeta = (format?: string) =>
	FORMAT_META[format ?? "csv"] ?? { icon: <InsertDriveFileOutlinedIcon />, color: "#64748b" };

/**
 * A mark and a colour per domain, for the list's group headings.
 *
 * Four or five headings of identical grey capitals are a list you have to read
 * from the top every time; an icon and a hue make each run findable at a
 * glance, and the row's left edge inherits the same colour so a row is still
 * placed once it has scrolled away from its heading.
 */
const DOMAIN_META: Record<string, { icon: ReactNode; color: string }> = {
	// Cyan rather than the obvious clinical red: healthcare holds all three DICOM
	// samples, and a red heading directly above red DICOM chips read as one thing.
	Healthcare: { icon: <LocalHospitalOutlinedIcon />, color: "#0891b2" },
	"Public Distribution": { icon: <LocalGroceryStoreOutlinedIcon />, color: "#ca8a04" },
	"Citizen Services": { icon: <SupportAgentOutlinedIcon />, color: "#be123c" },
	Banking: { icon: <AccountBalanceOutlinedIcon />, color: "#1d4ed8" },
	Mobility: { icon: <DirectionsCarOutlinedIcon />, color: "#7c3aed" },
	Research: { icon: <ScienceOutlinedIcon />, color: "#4338ca" },
	Ecommerce: { icon: <ShoppingCartOutlinedIcon />, color: "#c2410c" },
	Municipal: { icon: <ApartmentOutlinedIcon />, color: "#15803d" },
};

const domainMeta = (domain: string) =>
	DOMAIN_META[domain] ?? { icon: <FolderOutlinedIcon />, color: "#64748b" };

const PREVIEW_ROWS_COUNT = 10;

/**
 * A folder can hold thousands of files; the sample picker lists the first
 * matches only and relies on typing to find the rest, rather than mounting a
 * menu item per file.
 */
const filterFolderEntries = createFilterOptions<FolderEntry>({
	limit: 200,
	stringify: (entry) => entry.path,
});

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
    name: "Patient Records",
    description: "Healthcare dataset containing patient information, clinical details, and treatment records for anonymization and privacy-preserving analytics demonstrations.",
    domain: "Healthcare",
    csvPath: "/samples/healthcare_standard.csv",
    inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/healthcare_standard.csv.enc",
	},
	{
    id: "healthcare_mismatch",
    name: "Administrative Records",
    description: "Healthcare dataset containing patient information with inconsistencies between column labels and stored values, designed to evaluate data profiling and privacy detection capabilities.",
    domain: "Healthcare",
    csvPath: "/samples/healthcare_mismatch.csv",
    inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/healthcare_mismatch.csv.enc",
	},
	{
		id: "telangana_ration",
		// Filed under what the data is, not where it came from: a state is not a
		// domain, and "Telangana" told a reader nothing about what the file holds.
		// The provenance moves into the description, where it belongs.
		name: "Public Distribution — Ration Cards",
		description: "Synthetic ration card records from Telangana, carrying Aadhaar UIDs, caste and location. Tests: DPDPA 2023 compliance.",
		domain: "Public Distribution",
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
		name: "Patient Records in JSON (JSON)",
		description: "Patient records as a JSON array (Aadhaar, contact, clinical fields). Tests: JSON input.",
		domain: "Healthcare",
		csvPath: "/samples/healthcare_records.json",
		inputBlobUrl:
			"https://anondata2.blob.core.windows.net/encrypted-data/healthcare_records.json.enc",
		format: "json",
	},
	{
		id: "healthcare_multi_xlsx",
		name: "Patient Records in Excel (Excel)",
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
		// Same correction as the ration sample above — the state moves into the
		// description and the domain says what the records are.
		name: "Citizen Services — Grievances (Jansamvaad)",
		description: "Citizen grievance records from Haryana's Jansamvaad portal, with a free-text complaint field containing embedded names and addresses. Tests: Free Text Anonymization.",
		domain: "Citizen Services",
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
		label: "I have data in my local machine",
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
		label: "Explore the platform with sample data",
		helper:
			"Start from one of our pre-configured sample datasets. Nothing of yours is uploaded.",
	},
];

const SOURCE_BOX_ICON: Record<DataSourceMode, ReactNode> = {
	direct: <InsertDriveFileOutlinedIcon />,
	upload: <CloudQueueIcon />,
	existing: <DatasetOutlinedIcon />,
};

const SOURCE_BOX_ACCENT: Record<DataSourceMode, string> = {
	direct: "#4f46e5",
	upload: "#0b7f66",
	existing: "#b0590f",
};

// One card per DATA_SOURCE_OPTIONS entry, styled like the OptionPage's
// two-big-boxes chooser so the "where is your data" step reads as the same
// kind of decision rather than a plain settings form.
/**
 * Deliberately the same recipe as the technique chooser's cards (see
 * OptionPage/optionPage.styles.ts choiceBoxSx) — radius, padding, corner glow
 * and hover lift. Both pages ask the same shape of question, so they should
 * not look like two different products.
 *
 * Basis 0 rather than a wide one: sized from a 320px starting point, the
 * browser's "does this fit on one line" check overflowed once the wizard
 * sidebar took its share and the third card wrapped to its own row.
 */
const sourceBoxSx = (isDark: boolean, active: boolean, accent: string) =>
	({
		position: "relative",
		overflow: "hidden",
		flex: "1 1 0",
		// The 280px floor is what keeps the three cards from collapsing into
		// slivers on a desktop row. On a phone they are stacked one per row
		// anyway, and the floor only risks overflowing the narrowest devices.
		minWidth: { xs: 0, md: 280 },
		maxWidth: { xs: "100%", md: 520 },
		display: "flex",
		flexDirection: "column",
		borderRadius: "20px",
		padding: { xs: "26px 20px", md: "40px 36px" },
		background: isDark
			? "linear-gradient(160deg, #121926, #0e1420)"
			: "rgba(255, 255, 255, 0.92)",
		// Every card carries its own accent border, not just the selected one —
		// with it on the selected card alone, the other two read as disabled
		// rather than as the equal choices they are.
		border: `${active ? 2 : 1.5}px solid ${active ? accent : `${accent}66`}`,
		boxShadow: active
			? `0 8px 24px ${accent}33`
			: isDark
				? "0 12px 30px rgba(0,0,0,0.4)"
				: "0 12px 30px rgba(15, 23, 42, 0.10)",
		transition: "transform 0.25s ease, box-shadow 0.25s ease, border-color 0.18s ease",
		"&::before": {
			content: '""',
			position: "absolute",
			top: -70,
			right: -70,
			width: 200,
			height: 200,
			borderRadius: "50%",
			background: accent,
			opacity: isDark ? 0.22 : 0.14,
			filter: "blur(48px)",
			zIndex: -1,
			pointerEvents: "none",
		},
		"&:hover": {
			transform: "translateY(-4px)",
			boxShadow: isDark
				? "0 0 26px rgba(45,212,167,0.16)"
				: "0 16px 36px rgba(15, 23, 42, 0.16)",
		},
	}) as const;

const sourceIconWrapSx = (accent: string) =>
	({
		width: 64,
		height: 64,
		borderRadius: "16px",
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		background: `${accent}1a`,
		color: accent,
		marginBottom: "20px",
		"& svg": { fontSize: 32 },
	}) as const;

/**
 * One row in the sample list.
 *
 * The gallery used to be twelve of these as cards in a four-wide grid, each
 * carrying a name, three chips and a full sentence — a wall the reader had to
 * work through before the preview, which sat below all of it. As rows in a
 * narrow column beside the preview, the whole set is scannable and choosing one
 * shows it immediately to the right.
 */
const sampleRowSx = (isDark: boolean, selected: boolean, domainColor: string) =>
	({
		cursor: "pointer",
		px: 1.25,
		py: 0.9,
		borderRadius: "10px",
		/*
		 * The leading edge carries the domain's colour rather than a full border,
		 * so a list of twelve does not read as twelve boxes — and a row that has
		 * scrolled away from its heading is still placed by it. Selection deepens
		 * that edge instead of replacing it, which would have cost the row its
		 * only remaining tie to its group at the moment it is being looked at.
		 */
		borderLeft: `3px solid ${selected ? domainColor : `${domainColor}40`}`,
		background: selected
			? isDark
				? "rgba(45,212,167,0.10)"
				: "#eef2ff"
			: "transparent",
		transition: "background-color 0.15s ease, border-color 0.15s ease",
		"&:hover": {
			background: selected
				? isDark
					? "rgba(45,212,167,0.14)"
					: "#e0e7ff"
				: isDark
					? "rgba(255,255,255,0.04)"
					: "#f1f5f9",
		},
	}) as const;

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
	// .ndjson/.jsonl only as FHIR NDJSON, wrapped into a Bundle at pick (utils/fhirDetect.ts)
	json: ".json,.ndjson,.jsonl",
	excel: ".xlsx,.xls",
	dicom: ".dcm",
	image: ".png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp",
};

const DIRECT_ACCEPT = DIRECT_FORMATS.map((f) => DIRECT_EXTENSIONS[f]).join(",");

const detectFormat = detectDatasetFormat;

/**
 * The sample's name with what the row already says stripped off it.
 *
 * Every name reads "Healthcare — Records (JSON)": exactly right in a flat grid,
 * and pure repetition in a row that sits under a HEALTHCARE heading next to a
 * JSON chip. Both affixes are removed only when they actually match this
 * sample's domain and format, so a name that carries neither is left alone.
 */
const sampleShortName = (sample: SampleDataset) => {
	const [prefix, ...rest] = sample.name.split(" — ");
	const withoutDomain =
		rest.length && prefix.trim() === sample.domain ? rest.join(" — ") : sample.name;

	const formatLabel = FORMAT_LABEL[sample.format ?? "csv"];
	const suffix = ` (${formatLabel})`;
	return withoutDomain.toLowerCase().endsWith(suffix.toLowerCase())
		? withoutDomain.slice(0, -suffix.length)
		: withoutDomain;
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
	/**
	 * Two views behind one wizard step.
	 *
	 * "choose" asks where the data is; "browse" is the dataset page — the
	 * sample gallery when exploring, and the preview of whatever ended up
	 * selected in every mode. Splitting them keeps the chooser to three
	 * comparable cards instead of one card that silently grows a gallery and a
	 * preview table inside it.
	 */
	const [stage, setStage] = useState<"choose" | "browse">("choose");
	const [isSampleLoading, setIsSampleLoading] = useState(false);
	/**
	 * Name of the file being read, for the wait below. Only a user-brought file
	 * sets it — a sample is named by the row that is already highlighted.
	 */
	const [loadingFileName, setLoadingFileName] = useState<string | null>(null);
	const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
	/*
	 * Identifies the in-flight sample load. Bumped by every new selection and on
	 * unmount, so a fetch that resolves late can tell it has been superseded.
	 */
	const sampleLoadToken = useRef(0);
	useEffect(
		() => () => {
			sampleLoadToken.current += 1;
		},
		[]
	);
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

	const [directFileInfo, setDirectFileInfo] = useState<{
		name: string;
		size: number;
		estimatedRows: number | null;
		exactRows: boolean;
	} | null>(null);
	/** Set only for a folder upload; directFileInfo then describes its sample. */
	const [directFolder, setDirectFolder] = useState<FolderSelection | null>(null);
	/** What the local card's one upload button picks: a file or a folder. */
	const [localShape, setLocalShape] = useState<FileOrFolder>("file");
	/** CSV / JSON folders only: the whole folder read as one dataset. */
	const [folderRecords, setFolderRecords] = useState<FolderRecordSummary | null>(null);

	const datasetName = useSelector(getLocalDatasetName);
	const isDataLoaded = useSelector(getLocalDatasetIsLoaded);
	const error = useSelector(getLocalDatasetError);
	const previewRows = useSelector(getLocalDatasetPreviewRows);
	const datasetFormat = useSelector(getLocalDatasetFormat);
	const datasetSheets = useSelector(getLocalDatasetSheets);
	const datasetFolder = useSelector(getLocalDatasetFolder);
	// Cloud flow: the blob URL given later names a folder, not one file.
	const cloudInputIsFolder = useSelector(getInputIsFolder);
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
		// image extensions too, and flatten anything left over — brackets and
		// quotes are path syntax to final-form as well.
		//
		// A segment that parses as a number is an ARRAY index to final-form, and
		// writing one onto the (object) form values throws "Cannot set a numeric
		// property on an object". Android names camera photos by timestamp
		// (1728301234567.jpg), so "Take photo" hit this on every capture; a file
		// called 2024.csv does too. Prefix such names so the key is never numeric.
		const strippedName = fileName
			.replace(/\.(csv|xlsx?|json|dcm|png|jpe?g|bmp|tiff?|webp|tar)$/i, "")
			.replace(/[.[\]'"]/g, "_");
		const datasetNameWithoutExt = isNaN(Number(strippedName))
			? strippedName
			: `dataset_${strippedName}`;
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

	/**
	 * FileUploader parses in its own component, so this page only ever heard about
	 * a file once it was fully read. Move to the preview page and raise the
	 * loading state at the START of that read instead — same as
	 * handleDirectFileSelect — or a large workbook leaves the user on the source
	 * cards with a button that looks like it did nothing.
	 */
	const handleFileLoadStart = (file: File) => {
		setLoadingFileName(file.name);
		setIsSampleLoading(true);
		setStage("browse");
	};

	const handleFileLoad = (
		data: any[],
		fileName: string,
		file: File,
		format: LocalDatasetFormat,
		sheets?: { name: string; rows: any[] }[]
	) => {
		localFileRef.file = file;
		// Picking a file is what moves the user on to the dataset page.
		setStage("browse");
		// Before the branch below, so the excel early-return clears it too.
		setIsSampleLoading(false);
		setLoadingFileName(null);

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
		setIsSampleLoading(false);
		setLoadingFileName(null);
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
		/*
		 * Every await below can resolve after the user has moved on — picked a
		 * different sample, or clicked Next while this one was still loading.
		 * Seeding the form and the store at that point writes a dataset into a
		 * step that has already been left, so each load carries a token and a
		 * superseded one goes quiet instead.
		 */
		const token = ++sampleLoadToken.current;
		const superseded = () => sampleLoadToken.current !== token;
		const applyLoaded = (...args: Parameters<typeof applyLoadedData>) => {
			if (superseded()) return;
			applyLoadedData(...args);
		};
		const doneLoading = () => {
			if (!superseded()) setIsSampleLoading(false);
		};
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
				applyLoaded([{ file: fileName, size: buf.byteLength }], fileName, "image");
				doneLoading();
				return;
			}

			if (sample.format === "dicom") {
				const response = await fetch(sample.csvPath, { cache: "no-store" });
				if (!response.ok) throw new Error(`${response.status}`);
				const buf = await response.arrayBuffer();
				const row = readDicomRow(buf);
				const fileName = sample.csvPath.split("/").pop() || `${sample.id}.dcm`;
				localFileRef.file = new File([buf], fileName, { type: "application/dicom" });
				applyLoaded([row], fileName, "dicom");
				doneLoading();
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
				applyLoaded(rows, fileName, "json");
				doneLoading();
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
				applyLoaded(
					allSheets[0]?.rows ?? [],
					fileName,
					"excel",
					previewSheets,
					columns,
					columnTypes
				);
				doneLoading();
				return;
			}

			const response = await fetch(sample.csvPath, { cache: "no-store" });
			if (!response.ok) throw new Error(`${response.status}`);
			const csvText = await response.text();
			Papa.parse(csvText, {
				header: true,
				skipEmptyLines: true,
				complete: (results) => {
					if (superseded()) return;
					if (results.errors.length > 0 || !results.data?.length) {
						doneLoading();
						return;
					}
					localFileRef.file = new File([csvText], `${sample.id}.csv`, { type: "text/csv" });
					applyLoaded(results.data as any[], `${sample.id}.csv`, "csv");
					applyPrefilledSampleConfig(sample.id, sample.id);
					doneLoading();
				},
				error: () => doneLoading(),
			});
		} catch {
			doneLoading();
		}
	};

	/**
	 * Bring the preview to the reader after a pick.
	 *
	 * Only needed for a file the user brought, where the preview renders below
	 * the card that loaded it. In the sample gallery the preview sits in the pane
	 * beside the list and is already on screen, so scrolling to it would only
	 * shove the list's own heading out of view.
	 */
	const previewRef = useRef<HTMLDivElement | null>(null);
	useEffect(() => {
		if (dataSourceMode === "existing") return;
		if (!isDataLoaded || !previewRef.current) return;
		previewRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
	}, [dataSourceMode, isDataLoaded, datasetName]);

	/*
	 * The stage is advanced by the file-pick handlers, never derived from
	 * `isDataLoaded`.
	 *
	 * Deriving it meant that arriving here with a dataset still in the store —
	 * which is exactly what coming back from a later step looks like — skipped
	 * the chooser entirely and dropped the user straight on the dataset page,
	 * with no sign the three cards existed.
	 */

	// Backs out of a selected sample to the browsing carousel — without this,
	// selecting a sample would be a one-way door with no way back except
	// re-running the whole step from the wizard's own Previous button.
	const handleChangeSample = () => {
		setSelectedSampleId(null);
		dispatch(clearLocalDataset());
	};

	/**
	 * Why a file cannot be sent, or null. Shared by a single file and by every
	 * member of a folder — the per-format cap is about what one file costs the
	 * enclave to process, which does not change when it arrives with others.
	 */
	const directFileProblem = (file: File, format: LocalDatasetFormat): string | null => {
		const maxBytes = direct_upload.maxBytesByFormat[format];
		if (file.size > maxBytes) {
			return `${file.name} is ${formatFileSize(file.size)}, over the ${formatFileSize(
				maxBytes
			)} limit for ${format.toUpperCase()} direct upload.`;
		}
		if (file.size === 0) return `${file.name} is empty.`;
		return null;
	};

	/**
	 * The enclave caps an upload at maxChunks, so the largest sendable file is
	 * chunkSize * maxChunks. Name both numbers: the previous message stated the
	 * limit without the values that produce it, which is useless once the chunk
	 * size has been overridden for testing.
	 */
	const chunkLimitProblem = (what: string, bytes: number): string | null => {
		const neededChunks = Math.ceil(bytes / direct_upload.chunkSize);
		if (neededChunks <= direct_upload.maxChunks) return null;
		const maxFile = direct_upload.chunkSize * direct_upload.maxChunks;
		return (
			`${what} is ${formatFileSize(bytes)} and would need ${neededChunks} chunks of ` +
			`${formatFileSize(direct_upload.chunkSize)}, but the secure environment accepts at most ` +
			`${direct_upload.maxChunks} — a ${formatFileSize(maxFile)} limit at this chunk size.`
		);
	};

	/**
	 * Head-slice preview of `file`, registered as the dataset `datasetFileName`.
	 *
	 * The two differ only for a folder: the preview is read from its sample, but
	 * the dataset is the whole bundle, so that is the name the config and the job
	 * carry.
	 */
	const loadDirectPreview = async (
		file: File,
		format: LocalDatasetFormat,
		datasetFileName: string,
		/** A tabular folder: configure the whole folder's columns, count its rows. */
		folder?: FolderRecordSummary
	) => {
		if (format === "csv" || format === "json") {
			const preview =
				format === "csv"
					? await previewCsvHead(file, direct_upload.previewBytes, PREVIEW_ROWS_COUNT)
					: await previewJsonHead(file, direct_upload.previewBytes, PREVIEW_ROWS_COUNT, {
							// One patient per file is the common folder shape.
							objectIsRecord: Boolean(folder),
						});

			if (!preview.rows.length) {
				throw new Error(`No readable records were found at the start of ${file.name}.`);
			}
			applyLoadedData(
				preview.rows,
				datasetFileName,
				format,
				undefined,
				folder?.columns ?? preview.columns,
				undefined,
				folder ? folder.estimatedRows : preview.estimatedRowCount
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
				datasetFileName,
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
			const row = readDicomRow(buf);
			applyLoadedData([row], datasetFileName, "dicom");
			setDirectFileInfo({ name: file.name, size: file.size, estimatedRows: 1, exactRows: true });
		} else {
			// An image has no records to parse or preview as rows. ImagePreview
			// renders it from localFileRef, so the single descriptive row here is
			// only what applyLoadedData needs to register the dataset — and it must
			// not be read as data.
			applyLoadedData([{ file: file.name, size: file.size }], datasetFileName, "image");
			setDirectFileInfo({ name: file.name, size: file.size, estimatedRows: null, exactRows: true });
		}

		// Nothing about this run touches Azure Blob — not the input, and not the
		// output, which comes back encrypted to a key only this browser holds.
		dispatch(setInputBlobUrl(""));
		dispatch(setOutputContainerUrl(""));
		dispatch(setKeyVaultUrl(""));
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
	const handleDirectFileSelect = async (picked: File) => {
		dispatch(clearLocalDataset());
		setDirectFileInfo(null);
		setDirectFolder(null);
		setFolderRecords(null);
		localFileRef.bundle = null;
		localFileRef.fhirWrap = null;

		// FHIR that is not a Bundle (one resource, an array of resources, or bulk-export
		// NDJSON) is wrapped into a collection Bundle here, before anything reads it, so
		// the preview, the FHIR levels panel, the upload and the output comparison all
		// see one Bundle (2026-11-24, utils/fhirDetect.ts). Anything else is unchanged.
		let file = picked;
		let fhirWrap: FhirWrap | null = null;
		if (isNdjsonName(picked.name) || detectFormat(picked.name) === "json") {
			const wrapped = await wrapNonBundleFhirFile(picked);
			if (wrapped) {
				file = wrapped.file;
				fhirWrap = wrapped.wrap;
			} else if (isNdjsonName(picked.name)) {
				dispatch(
					setLocalDatasetError(
						picked.size > FHIR_WRAP_LIMIT
							? "FHIR NDJSON over 64 MB can't be converted in the browser. Split it into smaller files."
							: NDJSON_NOT_FHIR
					)
				);
				return;
			}
		}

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

		const problem =
			directFileProblem(file, format) ?? chunkLimitProblem("This file", file.size);
		if (problem) {
			dispatch(setLocalDatasetError(problem));
			return;
		}

		// Past validation, so this pick will produce a dataset — move on to the
		// page that previews it.
		setStage("browse");

		setLoadingFileName(file.name);
		setIsSampleLoading(true);
		try {
			localFileRef.file = file;
			localFileRef.fhirWrap = fhirWrap ? { ...fhirWrap, file } : null;
			dispatch(resetDirectUpload());
			dispatch(setDirectUploadEnabled(true));
			await loadDirectPreview(file, format, file.name);
		} catch (e) {
			localFileRef.file = null;
			localFileRef.fhirWrap = null;
			dispatch(resetDirectUpload());
			dispatch(
				setLocalDatasetError(
					e instanceof Error ? e.message : "Could not read the start of this file."
				)
			);
		} finally {
			setIsSampleLoading(false);
			setLoadingFileName(null);
		}
	};

	/** Preview one member of the folder as its sample. */
	const loadFolderSample = async (
		selection: FolderSelection,
		entry: FolderEntry,
		records: FolderRecordSummary | null
	) => {
		localFileRef.file = entry.file;
		await loadDirectPreview(
			entry.file,
			selection.format,
			`${selection.folderName}.tar`,
			records ?? undefined
		);
		// After loadDirectPreview: applyLoadedData replaces the metadata wholesale.
		dispatch(
			setLocalDatasetFolder({
				name: selection.folderName,
				fileCount: selection.entries.length,
				totalBytes: selection.totalBytes,
				samplePath: entry.path,
			})
		);
	};

	/**
	 * Direct upload of a folder: every file in it, run with one configuration.
	 *
	 * The files are assumed to be the same kind of data, so one of them stands in
	 * as the sample the configuration is built from. What is uploaded is a tar of
	 * all of them (utils/folderBundle.ts) — to the chunked upload it is just one
	 * more file, and the enclave unpacks it.
	 */
	const handleDirectFolderSelect = async (picked: File[]) => {
		dispatch(clearLocalDataset());
		setDirectFileInfo(null);
		setDirectFolder(null);
		setFolderRecords(null);
		localFileRef.file = null;
		localFileRef.bundle = null;

		const folderName = picked[0]?.webkitRelativePath.split("/")[0] || "folder";
		// Sorting a large folder is quick but not instant (DICOM is recognised by
		// content), so the card shows it is working before the stage changes.
		setLoadingFileName(folderName);
		setIsSampleLoading(true);
		try {
			const selection = await collectFolder(
				picked.map((file) => ({ file, relativePath: file.webkitRelativePath || file.name })),
				DIRECT_FORMATS
			);
			if (selection.entries.length > direct_upload.maxFolderFiles) {
				throw new Error(
					`"${selection.folderName}" holds ${selection.entries.length.toLocaleString()} files; ` +
						`a folder upload takes at most ${direct_upload.maxFolderFiles.toLocaleString()}.`
				);
			}
			for (const entry of selection.entries) {
				const problem = directFileProblem(entry.file, selection.format);
				if (problem) throw new Error(problem);
			}
			const bundle = buildTarBundle(selection);
			const folderCap = direct_upload.maxFolderBytesByFormat[selection.format];
			if (bundle.size > folderCap) {
				throw new Error(
					`The folder "${selection.folderName}" is ${formatFileSize(bundle.size)}; a folder ` +
						`upload of ${FORMAT_LABEL[selection.format] ?? selection.format} files takes at most ` +
						`${formatFileSize(folderCap)} in total.`
				);
			}
			const limit = chunkLimitProblem(`The folder "${selection.folderName}"`, bundle.size);
			if (limit) throw new Error(limit);

			// Before the stage changes, so an unreadable file is reported on the
			// card rather than under an empty preview.
			const records =
				selection.format === "csv" || selection.format === "json"
					? await summariseFolderRecords(selection)
					: null;

			setStage("browse");
			localFileRef.bundle = bundle;
			setDirectFolder(selection);
			setFolderRecords(records);
			dispatch(resetDirectUpload());
			dispatch(setDirectUploadEnabled(true));

			setLoadingFileName(selection.entries[0].path);
			await loadFolderSample(selection, selection.entries[0], records);
		} catch (e) {
			localFileRef.file = null;
			localFileRef.bundle = null;
			setDirectFolder(null);
			setFolderRecords(null);
			dispatch(resetDirectUpload());
			dispatch(
				setLocalDatasetError(e instanceof Error ? e.message : "Could not read this folder.")
			);
		} finally {
			setIsSampleLoading(false);
			setLoadingFileName(null);
		}
	};

	/** Swap which member of the folder is previewed. The upload is unchanged. */
	const handleFolderSampleChange = async (entry: FolderEntry) => {
		if (!directFolder) return;
		setLoadingFileName(entry.path);
		setIsSampleLoading(true);
		try {
			await loadFolderSample(directFolder, entry, folderRecords);
		} catch (e) {
			dispatch(
				setLocalDatasetError(
					e instanceof Error ? e.message : `Could not read ${entry.path}.`
				)
			);
		} finally {
			setIsSampleLoading(false);
			setLoadingFileName(null);
		}
	};

	useEffect(() => {
		dispatch(clearLocalDataset());
		setSelectedSampleId(null);
		setDirectFileInfo(null);
		setDirectFolder(null);
		setFolderRecords(null);
		// Only when leaving direct upload. Resetting it on the way IN raced the
		// file picker: handleDirectFileSelect enables direct upload, and this
		// effect — running a render later, once `dataSourceMode` had caught up —
		// switched it straight back off. The encryption step then saw a blob run
		// with no blob URLs and offered neither the upload nor a way to start it.
		// A cloud folder belongs to the cloud card alone; any other source, or the
		// DP flow (which takes no folders), starts from a single file.
		if (dataSourceMode !== "upload" || isDPFlow) dispatch(setInputIsFolder(false));
		if (dataSourceMode !== "direct") {
			dispatch(resetDirectUpload());
			localFileRef.bundle = null;
		}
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

	/*
	 * `selectedSampleId` used to be enough on its own, but it is set the instant
	 * the card is clicked while the fetch/parse behind it is still running — so
	 * Next lit up before there was a dataset. Clicking it then advanced to a
	 * config step with no columns, and the load landing afterwards re-seeded the
	 * form underneath it. Wait for the data.
	 */
	const canProceed =
		dataSourceMode === "direct"
			? isDataLoaded && Boolean(directFileInfo)
			: isDataLoaded && !isSampleLoading;

	const filteredSampleDatasets =
		formatFilter === "all"
			? visibleSampleDatasets
			: visibleSampleDatasets.filter((s) => (s.format ?? "csv") === formatFilter);

	/**
	 * Samples bucketed under their domain, in the order the domains first appear.
	 *
	 * Twelve flat rows is a list you read; four short labelled runs is a list you
	 * scan — and the domain is the first thing anyone picking a demo dataset is
	 * choosing by.
	 */
	const samplesByDomain = filteredSampleDatasets.reduce<
		Array<{ domain: string; items: SampleDataset[] }>
	>((groups, sample) => {
		const group = groups.find((g) => g.domain === sample.domain);
		if (group) group.items.push(sample);
		else groups.push({ domain: sample.domain, items: [sample] });
		return groups;
	}, []);

	/**
	 * The preview itself, without the box it sits in.
	 *
	 * Two layouts need it: beside the list when browsing samples, and below the
	 * card when the user brought their own file. Sharing one definition keeps the
	 * Excel join-key picker from existing in only one of them.
	 */
	const previewPane =
		isDataLoaded && previewRows.length > 0 && datasetFormat !== "dicom" ? (
			<>
				<Typography variant="h6" sx={{ mb: 2 }}>
					Dataset Preview: {datasetName}
				</Typography>
				{datasetFormat === "image" ? (
					// An image has no rows to tabulate — show the picture itself.
					<ImagePreview caption="Selected image — rendered locally, never uploaded from the browser" />
				) : (
					<DatasetPreview format={datasetFormat} rows={previewRows} sheets={datasetSheets} />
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
									<Chip size="small" label={option} {...getTagProps({ index })} />
								))
							}
						/>
					</Box>
				)}
			</>
		) : null;

	/**
	 * What a folder upload will send, and which of its files is standing in as
	 * the sample. Rendered above the preview rather than on the source card:
	 * the card is not on screen once the preview is, and choosing a different
	 * sample is a decision made while looking at the preview.
	 */
	const folderSample =
		directFolder?.entries.find((e) => e.path === datasetFolder?.samplePath) ??
		directFolder?.entries[0];
	// Tabular folders are one dataset to k-anonymity; DICOM and image run per file.
	const isTabularFolder =
		directFolder?.format === "csv" ||
		directFolder?.format === "json" ||
		directFolder?.format === "excel";
	const folderPanel =
		dataSourceMode === "direct" && directFolder && folderSample ? (
			<Box
				sx={{
					display: "flex",
					flexWrap: "wrap",
					alignItems: "flex-start",
					gap: 2,
					p: 2,
					mb: 3,
					border: "1px solid",
					borderColor: isDark ? "rgba(28,42,62,0.8)" : "#e2e8f0",
					borderRadius: "14px",
					background: isDark ? "rgba(14,20,32,0.55)" : "#fff",
				}}
			>
				<FolderOutlinedIcon sx={{ fontSize: 36, color: formatMeta(directFolder.format).color }} />
				<Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
					<Typography variant="subtitle1" fontWeight={700} sx={{ wordBreak: "break-all" }}>
						{directFolder.folderName}
					</Typography>
					<Typography variant="body2" color="text.secondary">
						{directFolder.entries.length.toLocaleString()}{" "}
						{FORMAT_LABEL[directFolder.format] ?? directFolder.format} file
						{directFolder.entries.length === 1 ? "" : "s"} ·{" "}
						{formatFileSize(directFolder.totalBytes)}
					</Typography>
					{isTabularFolder ? (
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
							<strong>Anonymised together as one dataset.</strong> The files are combined
							before k-anonymity runs, so k holds across the whole folder — one file per
							patient is fine. The result is a single combined file, shuffled, with no
							trace of which file a record came from.
						</Typography>
					) : (
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
							Each file is de-identified separately with the same configuration, built
							from the sample below — so all of them should look like it.
							{directFolder.format === "dicom" &&
								" The sample's tags are shown with its image on the next step."}
						</Typography>
					)}
					{folderRecords && (
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
							{formatEstimatedRows(folderRecords.estimatedRows, folderRecords.exact)} records ·{" "}
							{folderRecords.columns.length} columns across all files
							{folderRecords.partialColumns.length > 0 &&
								` — ${folderRecords.partialColumns.length} not in every file (${folderRecords.partialColumns
									.slice(0, 4)
									.join(", ")}${folderRecords.partialColumns.length > 4 ? ", …" : ""}), configured all the same`}
						</Typography>
					)}
					{directFolder.format === "excel" && (
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
							Columns are taken from the sample workbook: every workbook needs the same
							sheets and columns.
						</Typography>
					)}
					{directFolder.skipped.length > 0 && (
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
							Not included ({directFolder.skipped.length}):{" "}
							{directFolder.skipped.slice(0, 5).join(", ")}
							{directFolder.skipped.length > 5 &&
								` and ${directFolder.skipped.length - 5} more`}
						</Typography>
					)}
				</Box>
				<Autocomplete
					size="small"
					disableClearable
					sx={{ flex: "1 1 280px", maxWidth: 440 }}
					options={directFolder.entries}
					value={folderSample}
					filterOptions={filterFolderEntries}
					getOptionLabel={(entry) => entry.path}
					isOptionEqualToValue={(a, b) => a.path === b.path}
					disabled={isSampleLoading}
					onChange={(_e, entry) => {
						if (entry && entry.path !== folderSample.path) void handleFolderSampleChange(entry);
					}}
					renderInput={(params) => (
						<TextField
							{...params}
							label="Sample file"
							helperText={`Previewing 1 of ${directFolder.entries.length.toLocaleString()} — pick another to check it looks the same`}
						/>
					)}
				/>
			</Box>
		) : null;

	return (
		<>
			<CardHeader title="Where is your data?" />

			{/* Not `.formComponent` — that class caps its content at 860px and
			    centers it, which was fine for a column of text fields but
			    squeezes and re-centers the wide 3-box chooser below. */}
			<div>
				<Box sx={{ mb: 3 }}>
					{stage === "browse" ? (
						<Box>
							<Box
								sx={{
									display: "flex",
									alignItems: "center",
									justifyContent: "space-between",
									flexWrap: "wrap",
									gap: 2,
									mb: 3,
								}}
							>
								<Box>
									<Typography variant="h6" fontWeight={700}>
										{dataSourceMode === "existing" ? "Sample datasets" : "Your dataset"}
									</Typography>
									<Typography variant="body2" color="text.secondary">
										{dataSourceMode === "existing"
											? isDPFlow
												? "Each one is pre-configured to demonstrate one differentially private query. Pick one to preview it."
												: "Pick one to preview it — the Data URLs page is then pre-filled automatically."
											: "Check the columns below, then continue."}
									</Typography>
								</Box>
								<CustomButton
									startIcon={<ArrowBackIcon />}
									onClick={() => {
										setStage("choose");
										if (dataSourceMode === "existing") handleChangeSample();
									}}
								>
									Choose a different source
								</CustomButton>
							</Box>

							{dataSourceMode === "existing" && (
								<Box
									sx={{
										display: "flex",
										flexDirection: { xs: "column", md: "row" },
										alignItems: "flex-start",
										gap: 3,
									}}
								>
									{/* Left: the list. Fixed width and its own scroll, so twelve
									    samples never push the preview off the screen. */}
									<Box
										sx={{
											flex: { md: "0 0 290px" },
											width: { xs: "100%", md: 290 },
											border: "1px solid",
											borderColor: isDark ? "rgba(28,42,62,0.8)" : "#e2e8f0",
											borderRadius: "14px",
											background: isDark ? "rgba(14,20,32,0.55)" : "#fff",
											p: 1,
										}}
									>
										{formatFilterOptions.length > 1 && (
											<Box
												sx={{
													display: "flex",
													flexWrap: "wrap",
													gap: 0.5,
													p: 0.75,
													mb: 0.5,
													borderBottom: "1px solid",
													borderColor: isDark ? "rgba(28,42,62,0.8)" : "#eef2f6",
												}}
											>
												<Chip
													label={`All (${visibleSampleDatasets.length})`}
													size="small"
													onClick={() => setFormatFilter("all")}
													color={formatFilter === "all" ? "primary" : "default"}
													variant={formatFilter === "all" ? "filled" : "outlined"}
													sx={{ height: 22, fontSize: "0.7rem" }}
												/>
												{formatFilterOptions.map((opt) => (
													<Chip
														key={opt.value}
														icon={formatMeta(opt.value).icon as ReactElement}
														label={`${opt.label} (${opt.count})`}
														size="small"
														onClick={() => setFormatFilter(opt.value)}
														variant={formatFilter === opt.value ? "filled" : "outlined"}
														/* Same hue as the format's chip on every row it filters
														   to, filled when active so the control still reads as
														   pressed rather than merely coloured. */
														sx={{
															height: 22,
															fontSize: "0.7rem",
															fontWeight: 600,
															...(formatFilter === opt.value
																? {
																		background: formatMeta(opt.value).color,
																		color: "#fff",
																		"&:hover": { background: formatMeta(opt.value).color },
																  }
																: {
																		color: formatMeta(opt.value).color,
																		borderColor: `${formatMeta(opt.value).color}59`,
																  }),
															"& .MuiChip-icon": { fontSize: 13, color: "inherit" },
														}}
													/>
												))}
											</Box>
										)}
										<Box sx={{ maxHeight: 520, overflowY: "auto", pr: 0.5 }}>
											{isSampleLoading
												? Array.from({ length: 8 }).map((_, i) => (
													<Box key={i} sx={{ px: 1.25, py: 1 }}>
														<Skeleton variant="text" width="70%" height={16} />
														<Skeleton variant="text" width="90%" height={12} />
													</Box>
												  ))
												: samplesByDomain.map((group) => (
													<Box key={group.domain} sx={{ mb: 1 }}>
														{/* Sticky so the heading of the run you are scrolling
														    through stays named, and in the domain's own colour so
														    the runs are told apart before they are read. */}
														<Box
															sx={{
																position: "sticky",
																top: 0,
																zIndex: 1,
																display: "flex",
																alignItems: "center",
																gap: 0.6,
																px: 1.25,
																py: 0.4,
																color: domainMeta(group.domain).color,
																background: isDark ? "rgba(14,20,32,0.97)" : "#fff",
																"& svg": { fontSize: 15 },
															}}
														>
															{domainMeta(group.domain).icon}
															<Typography
																variant="overline"
																sx={{
																	fontSize: "0.65rem",
																	fontWeight: 700,
																	letterSpacing: "0.08em",
																	lineHeight: 1.6,
																	color: "inherit",
																}}
															>
																{group.domain} ({group.items.length})
															</Typography>
															{/* Hairline in the same hue, so the group reads as a band. */}
															<Box
																sx={{
																	flex: 1,
																	height: "1px",
																	background: `${domainMeta(group.domain).color}33`,
																}}
															/>
														</Box>
														{group.items.map((sample) => (
															<Box
																key={sample.id}
																onClick={() => void handleSelectSample(sample)}
																sx={sampleRowSx(
																	isDark,
																	selectedSampleId === sample.id,
																	domainMeta(group.domain).color
																)}
															>
																<Box
																	sx={{
																		display: "flex",
																		alignItems: "center",
																		gap: 0.75,
																	}}
																>
																	<Typography
																		variant="subtitle2"
																		fontWeight={600}
																		sx={{
																			fontSize: "0.82rem",
																			flex: 1,
																			minWidth: 0,
																			overflow: "hidden",
																			textOverflow: "ellipsis",
																			whiteSpace: "nowrap",
																		}}
																	>
																		{sampleShortName(sample)}
																	</Typography>
																	<Chip
																		icon={formatMeta(sample.format).icon as ReactElement}
																		label={FORMAT_LABEL[sample.format ?? "csv"]}
																		size="small"
																		variant="outlined"
																		sx={{
																			height: 19,
																			fontSize: "0.62rem",
																			fontWeight: 600,
																			flexShrink: 0,
																			color: formatMeta(sample.format).color,
																			borderColor: `${formatMeta(sample.format).color}59`,
																			background: `${formatMeta(sample.format).color}14`,
																			"& .MuiChip-icon": {
																				fontSize: 12,
																				ml: 0.5,
																				mr: -0.25,
																				color: "inherit",
																			},
																		}}
																	/>
																</Box>
																{sample.dpQuery && (
																	<Chip
																		label={DP_QUERY_BADGE[sample.dpQuery].label}
																		size="small"
																		color={DP_QUERY_BADGE[sample.dpQuery].color}
																		sx={{ height: 17, fontSize: "0.62rem", fontWeight: 600, mt: 0.4 }}
																	/>
																)}
																{/* Two lines at most: the full sentence is in the
																    preview pane beside it. */}
																<Typography
																	variant="caption"
																	color="text.secondary"
																	sx={{
																		display: "-webkit-box",
																		WebkitLineClamp: 2,
																		WebkitBoxOrient: "vertical",
																		overflow: "hidden",
																		lineHeight: 1.3,
																	}}
																>
																	{sample.description}
																</Typography>
															</Box>
														))}
													</Box>
												  ))}
										</Box>
									</Box>

									{/* Right: whatever the selected row is. */}
									<Box sx={{ flex: 1, minWidth: 0, width: "100%" }} ref={previewRef}>
										{previewPane ??
											(isSampleLoading ? (
												<Box>
													<Skeleton variant="text" width="40%" height={28} sx={{ mb: 2 }} />
													<Skeleton variant="rounded" height={320} />
												</Box>
											) : datasetFormat === "dicom" && selectedSampleId ? (
												<Alert severity="info">
													DICOM tags are shown with the image itself on the next step,
													where they can be read alongside the pixel data they describe.
												</Alert>
											) : (
												<Alert severity="info">
													Pick a dataset on the left to preview it here.
												</Alert>
											))}
									</Box>
								</Box>
							)}
						</Box>
					) : (
						<>
						<Box
							sx={{
								display: "flex",
								flexWrap: "wrap",
								justifyContent: "flex-start",
								gap: 2.5,
								mt: 4,
								mb: 2,
							}}
						>
							{/* Box 1 — local file straight to the enclave */}
							<Box sx={sourceBoxSx(isDark, dataSourceMode === "direct", SOURCE_BOX_ACCENT.direct)}>
								<Box sx={sourceIconWrapSx(SOURCE_BOX_ACCENT.direct)}>
									{SOURCE_BOX_ICON.direct}
								</Box>
								<Typography variant="subtitle1" fontWeight={700} sx={{ mb: 0.5 }}>
									{DATA_SOURCE_OPTIONS[0].label}
								</Typography>
								<Typography variant="body2" color="text.secondary" sx={{ mb: 2, flexGrow: 1 }}>
									{DATA_SOURCE_OPTIONS[0].helper}
								</Typography>

								{dataSourceMode === "direct" && directFileInfo && directFolder && (
									<Alert severity="success" icon={<FolderOutlinedIcon />} sx={{ mb: 2 }}>
										<strong>{directFolder.folderName}</strong> —{" "}
										{directFolder.entries.length.toLocaleString()}{" "}
										{FORMAT_LABEL[directFolder.format] ?? directFolder.format} files (
										{formatFileSize(directFolder.totalBytes)})
										<Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
											{isTabularFolder
												? `Configured from the sample ${directFileInfo.name}, and anonymised as one combined dataset. `
												: `Configured from the sample ${directFileInfo.name}; each file is de-identified with that configuration. `}
											The folder is bundled, encrypted and uploaded at the Encryption
											step, once the secure environment has been attested.
										</Typography>
									</Alert>
								)}
								{dataSourceMode === "direct" && directFileInfo && !directFolder && (
									<Alert severity="success" sx={{ mb: 2 }}>
										<strong>{directFileInfo.name}</strong> ({formatFileSize(directFileInfo.size)})
										{directFileInfo.estimatedRows !== null && (
											<>
												{" · "}
												{formatEstimatedRows(directFileInfo.estimatedRows, directFileInfo.exactRows)} rows
											</>
										)}
										<Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
											{datasetFormat === "csv" || datasetFormat === "json"
												? `Only the first ${formatFileSize(direct_upload.previewBytes)} was read for this preview. `
												: ""}
											The file is encrypted and uploaded at the Encryption step, once the
											secure environment has been attested.
										</Typography>
									</Alert>
								)}
								{dataSourceMode === "direct" && (
									<Alert severity="info" sx={{ mb: 2 }}>
										The anonymised result is encrypted with a key that never leaves this
										browser and is kept only long enough for you to download it.{" "}
										<strong>Download it before closing this tab</strong> — it cannot be
										recovered afterwards.
									</Alert>
								)}

								{/* Shape first, then one button that uploads that shape — the same
								    pattern as the cloud card. Not offered for DP: one query per file
								    spends epsilon once per file, so over files that share people the
								    release is n x epsilon, not the epsilon chosen. The enclave and the
								    middleware refuse it too. */}
								{!isDPFlow && (
									<Box sx={{ mb: 1.5 }}>
										<FileOrFolderSwitch
											value={localShape}
											accent={SOURCE_BOX_ACCENT.direct}
											disabled={isSampleLoading}
											onChange={(shape) => {
												setLocalShape(shape);
												setDataSourceMode("direct");
											}}
										/>
									</Box>
								)}

								{/* Caption above, button last — the three cards only line their
								    buttons up on one row if nothing follows them. */}
								<Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
									{localShape === "folder"
										? `Every file in the folder: one type, one configuration · up to ${formatFileSize(
												direct_upload.maxFolderBytesByFormat.dicom
											)} for DICOM / images, ${formatFileSize(
												direct_upload.maxFolderBytesByFormat.csv
											)} for tables`
										: DIRECT_FORMATS.map(
												(f) =>
													`${FORMAT_LABEL[f] ?? f.toUpperCase()} ${formatFileSize(
														direct_upload.maxBytesByFormat[f]
													)}`
											).join(" · ")}
								</Typography>
								<Button
									variant="contained"
									component="label"
									className="wizard-cta-btn"
									startIcon={
										localShape === "folder" ? <DriveFolderUploadOutlinedIcon /> : <CloudUploadIcon />
									}
									disabled={isSampleLoading}
									/*
									 * The mode is set HERE, on the click that opens the OS dialog —
									 * not in onChange alongside the file. Switching mode runs the
									 * reset effect, which would otherwise land AFTER
									 * handleDirectFileSelect had enabled direct upload and wipe it.
									 */
									onClick={() => setDataSourceMode("direct")}
								>
									{isSampleLoading && dataSourceMode === "direct"
										? "Reading…"
										: localShape === "folder"
											? "Upload folder"
											: "Upload file"}
									{/* Keyed by shape: a directory picker is a different input, and
									    reusing one element would keep the other mode's attributes. */}
									{localShape === "folder" ? (
										<input
											key="folder"
											type="file"
											hidden
											multiple
											// Not in React's input typings; set as a plain attribute.
											ref={(el) => {
												el?.setAttribute("webkitdirectory", "");
												el?.setAttribute("directory", "");
											}}
											onChange={(e) => {
												const files = Array.from(e.target.files ?? []);
												e.target.value = "";
												if (files.length) void handleDirectFolderSelect(files);
											}}
										/>
									) : (
										<input
											key="file"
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
									)}
								</Button>
							</Box>

							{/* Box 2 — sample read for columns only, real data stays in cloud */}
							<Box sx={sourceBoxSx(isDark, dataSourceMode === "upload", SOURCE_BOX_ACCENT.upload)}>
								<Box sx={sourceIconWrapSx(SOURCE_BOX_ACCENT.upload)}>
									{SOURCE_BOX_ICON.upload}
								</Box>
								<Typography variant="subtitle1" fontWeight={700} sx={{ mb: 0.5 }}>
									{DATA_SOURCE_OPTIONS[1].label}
								</Typography>
								<Typography variant="body2" color="text.secondary" sx={{ mb: 1, flexGrow: 1 }}>
									{DATA_SOURCE_OPTIONS[1].helper}
								</Typography>
								{/* The size caveat, on the card it steers you to. It used to be a
								    paragraph of an alert under all three boxes, explaining the
								    browser's chunked-encryption cap to a reader who has no reason
								    to care why — only which box to pick. */}
								<Typography
									variant="caption"
									fontWeight={700}
									display="block"
									sx={{ mb: 1.5, color: "#dc2626" }}
								>
									Suggested in case of huge data
								</Typography>
								{/* Asked before the sample, not on the Data URLs step: it decides
								    how the sample is read (a JSON object is one record in a folder)
								    and the copy around it. Not for DP, which takes no folders. */}
								{!isDPFlow && (
									<Box sx={{ mb: 1.5 }}>
										<FileOrFolderSwitch
											value={cloudInputIsFolder ? "folder" : "file"}
											accent={SOURCE_BOX_ACCENT.upload}
											disabled={isSampleLoading}
											onChange={(shape) => {
												setDataSourceMode("upload");
												dispatch(setInputIsFolder(shape === "folder"));
											}}
										/>
										{cloudInputIsFolder && (
											<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
												Upload any one file from the folder as the sample — you give the
												folder's link on the next step. Up to{" "}
												{formatFileSize(direct_upload.maxFolderBytesByFormat.dicom)} for DICOM /
												images, {formatFileSize(direct_upload.maxFolderBytesByFormat.csv)} for tables.
											</Typography>
										)}
									</Box>
								)}
								{/* Same single-click shape as the local-file card: the button opens
								    the picker and marks this card as the chosen source. */}
								<FileUploader
									variant="button"
									onPick={() => setDataSourceMode("upload")}
									onLoadStart={handleFileLoadStart}
									onFileLoad={handleFileLoad}
									onError={handleError}
									sampleOfFolder={cloudInputIsFolder}
								/>
							</Box>

							{/* Box 3 — the gallery lives on its own page; this card only offers
							    the way into it, so all three read as one kind of choice. */}
							<Box sx={sourceBoxSx(isDark, dataSourceMode === "existing", SOURCE_BOX_ACCENT.existing)}>
								<Box sx={sourceIconWrapSx(SOURCE_BOX_ACCENT.existing)}>
									{SOURCE_BOX_ICON.existing}
								</Box>
								<Typography variant="subtitle1" fontWeight={700} sx={{ mb: 0.5 }}>
									{DATA_SOURCE_OPTIONS[2].label}
								</Typography>
								<Typography variant="body2" color="text.secondary" sx={{ mb: 2, flexGrow: 1 }}>
									{DATA_SOURCE_OPTIONS[2].helper}
								</Typography>
								<Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
									{visibleSampleDatasets.length} datasets · browse and preview before choosing
								</Typography>
								<Button
									variant="contained"
									className="wizard-cta-btn"
									startIcon={<DatasetOutlinedIcon />}
									onClick={() => {
										setDataSourceMode("existing");
										setStage("browse");
									}}
								>
									Explore datasets
								</Button>
							</Box>
						</Box>

						</>
					)}
				</Box>

				{error && (
					<Alert severity="error" sx={{ mt: 2 }}>
						{error}
					</Alert>
				)}

				{/*
				 * Only for a file the user brought: the sample gallery shows its
				 * preview in the pane beside the list instead.
				 *
				 * DICOM is excluded on purpose. Its "preview rows" are a single row of
				 * ~30 tag keywords, which renders as one very wide, one-row table that
				 * has to be scrolled sideways to read and tells the user nothing they
				 * are being asked to decide here. The tags get a proper viewer on the
				 * config step — image alongside values — which is where they matter.
				 */}
				{stage === "browse" &&
					dataSourceMode !== "existing" &&
					(isSampleLoading || previewPane || folderPanel) && (
					<Container maxWidth="xl" sx={{ mt: 4 }} ref={previewRef}>
						{folderPanel}
						{isSampleLoading ? (
							/*
							 * previewPane is null until the read finishes, and this stage is
							 * entered the moment the picker closes — so a file big enough to
							 * take a visible moment used to land the user on a page with a
							 * heading and nothing under it. The sample gallery already
							 * skeletons its own wait; this is the same treatment for the two
							 * paths that bring a file, which are the slower ones.
							 */
							<Box>
								<Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1 }}>
									<CircularProgress size={20} thickness={5} />
									<Typography variant="h6">
										Reading {loadingFileName ?? "your file"}…
									</Typography>
								</Box>
								<Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
									Large files take a few seconds. This happens in your browser — nothing has
									been sent anywhere yet.
								</Typography>
								<Skeleton variant="rounded" height={320} />
							</Box>
						) : (
							previewPane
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

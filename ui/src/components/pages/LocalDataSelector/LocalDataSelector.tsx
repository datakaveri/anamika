import { useContext, useEffect, useState } from "react";
import { useTheme } from "@mui/material/styles";
import { useDispatch, useSelector } from "react-redux";
import {
	Alert,
	Box,
	CardHeader,
	Chip,
	Container,
	FormControlLabel,
	Radio,
	RadioGroup,
	Skeleton,
	Typography,
} from "@mui/material";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import CSVParser from "@/components/ReusableComponents/CSVParser/CSVParser";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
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
import Papa from "papaparse";
import "../styles.scss";

const PREVIEW_ROWS_COUNT = 10;

const OUTPUT_CONTAINER_URL = "https://anondata2.blob.core.windows.net/output-data/";
const KEY_VAULT_URL = "https://anon-kv-p3dx.vault.azure.net/secrets/dataset-encryption-key/16452680acef4400baa1363dbb6d0bb6";

interface SampleDataset {
	id: string;
	name: string;
	description: string;
	domain: string;
	csvPath: string;
	inputBlobUrl: string;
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
		id: "hr_employee",
		name: "HR — Employee Records",
		description: "Payroll and employment data with PAN, bank account, salary. Tests: financial codes.",
		domain: "HR",
		csvPath: "/samples/hr_employee.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/hr_employee.csv.enc",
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
		id: "research_derivatives",
		name: "Research — Derivative Columns",
		description: "Age+DateOfBirth and Email+EmailDomain coexist. Tests: redundant column detection.",
		domain: "Research",
		csvPath: "/samples/research_derivatives.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/research_derivatives.csv.enc",
	},
	{
		id: "ecommerce_orders",
		name: "Ecommerce — Orders",
		description: "Customer order data with shipping addresses and contact details. Tests: QI detection.",
		domain: "Ecommerce",
		csvPath: "/samples/ecommerce_orders.csv",
		inputBlobUrl: "https://anondata2.blob.core.windows.net/encrypted-data/ecommerce_orders.csv.enc",
	},
];

const DOMAIN_COLOR: Record<string, "primary" | "success" | "warning" | "info" | "secondary"> = {
	Healthcare: "primary",
	HR: "success",
	Banking: "warning",
	Research: "info",
	Ecommerce: "secondary",
};

const LocalDataSelector = () => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);
	const values = useContext(FormValuesContext);
	const [dataSourceMode, setDataSourceMode] = useState<"upload" | "existing">("upload");
	const [isSampleLoading, setIsSampleLoading] = useState(false);
	const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);

	const datasetName = useSelector(getLocalDatasetName);
	const isDataLoaded = useSelector(getLocalDatasetIsLoaded);
	const error = useSelector(getLocalDatasetError);
	const previewRows = useSelector(getLocalDatasetPreviewRows);

	const applyLoadedData = (data: any[], fileName: string) => {
		const normalizedFileName = fileName.endsWith(".csv") ? fileName : `${fileName}.csv`;
		const datasetNameWithoutExt = normalizedFileName.replace(/\.csv$/i, "");
		dispatch(
			setLocalDatasetMetadata({
				fileName: normalizedFileName,
				datasetName: datasetNameWithoutExt,
				rowCount: data.length,
				columnCount: Object.keys(data[0] || {}).length,
				previewRows: data.slice(0, PREVIEW_ROWS_COUNT),
			})
		);

		const columns = extractColumnNames(data);
		form.change("data_type", datasetNameWithoutExt);
		form.change("dataset_name", normalizedFileName);
		form.change(`${datasetNameWithoutExt}.insensitive_columns`, columns);
		dispatch(setDatasetColumns(columns));

		const columnTypes = detectAllColumnTypes(data);
		dispatch(setDatasetColumnTypes(columnTypes));
	};

	const handleFileLoad = (data: any[], fileName: string, file: File) => {
		localFileRef.file = file;
		applyLoadedData(data, fileName);
	};

	const handleError = (errorMsg: string) => {
		dispatch(setLocalDatasetError(errorMsg));
	};

	const handleSelectSample = async (sample: SampleDataset) => {
		setSelectedSampleId(sample.id);
		dispatch(setInputBlobUrl(sample.inputBlobUrl));
		dispatch(setOutputContainerUrl(OUTPUT_CONTAINER_URL));
		dispatch(setKeyVaultUrl(KEY_VAULT_URL));

		dispatch(clearLocalDataset());
		setIsSampleLoading(true);
		try {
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
					applyLoadedData(results.data as any[], `${sample.id}.csv`);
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
			handleSelectSample(SAMPLE_DATASETS[0]);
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
						<FormControlLabel value="upload" control={<Radio />} label="Upload sample data" />
						<FormControlLabel value="existing" control={<Radio />} label="Use existing sample data" />
					</RadioGroup>
				</Box>

				{dataSourceMode === "upload" && (
					<CSVParser onFileLoad={handleFileLoad} onError={handleError} />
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
								<Box
									sx={{
										display: "grid",
										gridTemplateColumns: "repeat(3, 1fr)",
										gap: 1.5,
										"@media (max-width: 700px)": { gridTemplateColumns: "repeat(2, 1fr)" },
										"@media (max-width: 440px)": { gridTemplateColumns: "1fr" },
									}}
								>
									{SAMPLE_DATASETS.map((sample) => {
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
												<Chip
													label={sample.domain}
													size="small"
													color={DOMAIN_COLOR[sample.domain] ?? "default"}
													sx={{ mb: 0.75, height: 18, fontSize: "0.68rem" }}
												/>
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
											{SAMPLE_DATASETS.find((s) => s.id === selectedSampleId)?.name}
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
						<DataTable dataObject={previewRows} />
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

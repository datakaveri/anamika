import { useContext, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
	CardHeader,
	Container,
	Typography,
	Alert,
	Box,
	RadioGroup,
	FormControlLabel,
	Radio,
	CircularProgress,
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
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import Papa from "papaparse";
import "../styles.scss";

const PREVIEW_ROWS_COUNT = 10;
const EXISTING_SAMPLE_PATH = "/sample_synthetic_data.csv";

const LocalDataSelector = () => {
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);
	const values = useContext(FormValuesContext);
	const [dataSourceMode, setDataSourceMode] = useState<"upload" | "existing">(
		"upload"
	);
	const [isSampleLoading, setIsSampleLoading] = useState(false);

	// Get only metadata from Redux
	const datasetName = useSelector(getLocalDatasetName);
	const isDataLoaded = useSelector(getLocalDatasetIsLoaded);
	const error = useSelector(getLocalDatasetError);
	const previewRows = useSelector(getLocalDatasetPreviewRows);

	const applyLoadedData = (data: any[], fileName: string) => {
		const normalizedFileName = fileName.endsWith(".csv")
			? fileName
			: `${fileName}.csv`;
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

	const handleLoadExistingSample = async () => {
		setIsSampleLoading(true);
		try {
			const response = await fetch(EXISTING_SAMPLE_PATH, {
				cache: "no-store",
			});
			if (!response.ok) {
				throw new Error(
					`Could not load existing sample data (${response.status})`
				);
			}
			const csvText = await response.text();

			Papa.parse(csvText, {
				header: true,
				skipEmptyLines: true,
				complete: (results) => {
					if (results.errors.length > 0) {
						dispatch(
							setLocalDatasetError(
								`Error parsing sample CSV: ${results.errors[0].message}`
							)
						);
						setIsSampleLoading(false);
						return;
					}

					if (!results.data || results.data.length === 0) {
						dispatch(setLocalDatasetError("Sample CSV is empty"));
						setIsSampleLoading(false);
						return;
					}

					localFileRef.file = new File(
						[csvText],
						"sample_synthetic_data.csv",
						{ type: "text/csv" }
					);
					applyLoadedData(
						results.data as any[],
						"sample_synthetic_data.csv"
					);
					setIsSampleLoading(false);
				},
				error: (err) => {
					dispatch(
						setLocalDatasetError(
							`Error reading sample CSV: ${err.message || "Unknown error"}`
						)
					);
					setIsSampleLoading(false);
				},
			});
		} catch (err: any) {
			dispatch(
				setLocalDatasetError(
					err?.message || "Failed to load existing sample data"
				)
			);
			setIsSampleLoading(false);
		}
	};

	useEffect(() => {
		dispatch(clearLocalDataset());
		if (dataSourceMode === "existing") {
			handleLoadExistingSample();
		}
	}, [dataSourceMode]);

	const handleNext = () => {
		dispatch(incrementByAmount(5));
	};

	const handlePrevious = () => {
		if (values?.operations?.includes("dp")) {
			dispatch(incrementByAmount(2));
		} else {
			dispatch(decrement());
		}
	};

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
						onChange={(e) =>
							setDataSourceMode(
								e.target.value as "upload" | "existing"
							)
						}
					>
						<FormControlLabel
							value="upload"
							control={<Radio />}
							label="Upload sample data"
						/>
						<FormControlLabel
							value="existing"
							control={<Radio />}
							label="Use existing sample data"
						/>
					</RadioGroup>
				</Box>

				{dataSourceMode === "upload" ? (
					<CSVParser onFileLoad={handleFileLoad} onError={handleError} />
				) : (
					<Box
						sx={{
							display: "flex",
							alignItems: "center",
							justifyContent: "center",
							p: 2,
							border: "1px dashed #9ca3af",
							borderRadius: 2,
							backgroundColor: "rgba(255,255,255,0.7)",
							minHeight: 80,
						}}
					>
						{isSampleLoading ? (
							<Box
								sx={{
									display: "flex",
									alignItems: "center",
									gap: 1.2,
								}}
							>
								<CircularProgress size={20} />
								<Typography variant="body2">
									Loading existing sample data...
								</Typography>
							</Box>
						) : (
							<Typography variant="body2">
								Using existing sample file:{" "}
								<strong>sample_synthetic_data.csv</strong>
							</Typography>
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
					<CustomButton
						startIcon={<ArrowBackIcon />}
						onClick={handlePrevious}
					>
						Previous
					</CustomButton>

					<CustomButton
						onClick={handleNext}
						endIcon={<ArrowForwardIcon />}
						disabled={!isDataLoaded}
					>
						Next
					</CustomButton>
				</div>
			</div>
		</>
	);
};

export default LocalDataSelector;

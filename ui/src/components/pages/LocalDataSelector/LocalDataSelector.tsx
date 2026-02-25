import { useContext } from "react";
import { useDispatch, useSelector } from "react-redux";
import { CardHeader, Container, Typography, Alert } from "@mui/material";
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
	getLocalDatasetName,
	getLocalDatasetIsLoaded,
	getLocalDatasetError,
	getLocalDatasetPreviewRows,
} from "@/store/localDataset/localDatasetSlice";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import "../styles.scss";

const PREVIEW_ROWS_COUNT = 10;

const LocalDataSelector = () => {
	const dispatch = useDispatch();
	const form = useContext(FormControlContext);
	const values = useContext(FormValuesContext);

	// Get only metadata from Redux
	const datasetName = useSelector(getLocalDatasetName);
	const isDataLoaded = useSelector(getLocalDatasetIsLoaded);
	const error = useSelector(getLocalDatasetError);
	const previewRows = useSelector(getLocalDatasetPreviewRows);

	const handleFileLoad = (data: any[], fileName: string) => {
		const datasetNameWithoutExt = fileName.replace(".csv", "");
		dispatch(
			setLocalDatasetMetadata({
				fileName,
				datasetName: datasetNameWithoutExt,
				rowCount: data.length,
				columnCount: Object.keys(data[0] || {}).length,
				previewRows: data.slice(0, PREVIEW_ROWS_COUNT), // Only first 10 rows
			})
		);

		const columns = extractColumnNames(data);

		form.change("data_type", datasetNameWithoutExt);

		form.change("dataset_name", fileName);

		// Store all columns as insensitive columns initially
		form.change(`${datasetNameWithoutExt}.insensitive_columns`, columns);

		// Store columns in Redux
		dispatch(setDatasetColumns(columns));

		const columnTypes = detectAllColumnTypes(data);
		dispatch(setDatasetColumnTypes(columnTypes));
	};

	const handleError = (errorMsg: string) => {
		dispatch(setLocalDatasetError(errorMsg));
	};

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
				<CSVParser onFileLoad={handleFileLoad} onError={handleError} />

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


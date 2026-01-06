/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { useDispatch, useSelector } from "react-redux";
import {
	getRunDatasetResponse,
	getRunDatasetResponseStatus,
	runGetDataset,
} from "@/store/getDataset/getDatasetSlice";
import { useContext, useEffect } from "react";
import { Container, Typography } from "@mui/material";

import "./styles.scss";
import { FormValuesContext } from "@/components/pages";
import FullScreenLoader from "@/components/ReusableComponents/FullScreenLoader/FullScreenLoader";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
import { extractColumnNames } from "@/utils/extractColumnNames";
import { setDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { setDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";
import { detectAllColumnTypes } from "@/utils/detectColumnTypes";

const DatasetPreview = () => {
	const dispatch = useDispatch();
	const values = useContext(FormValuesContext);

	useEffect(() => {
		dispatch(runGetDataset(values.dataset_name));
	}, [dispatch, values.dataset_name]);

	const getDatasetResponse = useSelector(getRunDatasetResponse);
	const getDatasetResponseStatus = useSelector(getRunDatasetResponseStatus);

	// Extract and store column names and types when dataset is loaded
	useEffect(() => {
		if (
			getDatasetResponseStatus === "succeeded" &&
			getDatasetResponse &&
			getDatasetResponse.length > 0
		) {
			const columns = extractColumnNames(getDatasetResponse);
			dispatch(setDatasetColumns(columns));

			// Detect and store column types
			const columnTypes = detectAllColumnTypes(getDatasetResponse);
			dispatch(setDatasetColumnTypes(columnTypes));
		}
	}, [getDatasetResponse, getDatasetResponseStatus, dispatch]);

	return (
		<>
			<Container maxWidth="xl">
				{getDatasetResponseStatus === "pending" && <FullScreenLoader />}
				{getDatasetResponseStatus === "succeeded" ? (
					<>
						<Typography variant="h6">Dataset Preview</Typography>
						<DataTable dataObject={getDatasetResponse} />
					</>
				) : null}
			</Container>
		</>
	);
};

export default DatasetPreview;

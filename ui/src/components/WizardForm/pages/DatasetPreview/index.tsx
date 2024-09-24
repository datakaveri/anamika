/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { useDispatch, useSelector } from "react-redux";
import {
	getRunDatasetResponse,
	getRunDatasetResponseStatus,
	runGetDataset,
} from "@/store/getDataset/getDatasetSlice";
import { useContext, useEffect } from "react";
import { DataGrid, GridToolbar } from "@mui/x-data-grid";
import { Container, Typography } from "@mui/material";

import "./styles.scss";
import { FormValuesContext } from "../..";
import { getRunDatasetListStatus } from "@/store/getDatasetList/getDatasetListSlice";
import FullScreenLoader from "@/components/FullScreenLoader/FullScreenLoader";

const DatasetPreview = () => {
	const dispatch = useDispatch();
	const values = useContext(FormValuesContext);
	const datasetsStatus = useSelector(getRunDatasetListStatus);

	useEffect(() => {
		dispatch(runGetDataset(values.dataset_name));
	}, [dispatch, values.dataset_name]);

	const getDatasetResponse = useSelector(getRunDatasetResponse);
	const getDatasetResponseStatus = useSelector(getRunDatasetResponseStatus);

	const columns = [];
	const rows = [];

	if (getDatasetResponseStatus === "succeeded") {
		console.log("datasetPreview");

		Object.keys(getDatasetResponse[0]).map((el) => {
			if (el === "S.No") {
				columns.push({ field: el });
			}
		});

		Object.keys(getDatasetResponse[0]).map((el) => {
			if (el !== "S.No") {
				columns.push({ field: el });
			}
		});

		getDatasetResponse.map((el, index) => {
			rows.push({
				...el,
				id: index,
			});
		});
	}

	return (
		<>
			<Container maxWidth="xl">
				{getDatasetResponseStatus === "pending" && <FullScreenLoader />}
				{datasetsStatus === "idle" ? null : (
					<>
						<Typography variant="h6">Dataset Preview</Typography>
						<div style={{ height: 500, width: "100%" }}>
							{getDatasetResponseStatus === "succeeded" ? (
								<DataGrid
									columns={columns}
									rows={rows}
									slots={{
										toolbar: GridToolbar,
									}}
								/>
							) : null}
						</div>
					</>
				)}
			</Container>
		</>
	);
};

export default DatasetPreview;

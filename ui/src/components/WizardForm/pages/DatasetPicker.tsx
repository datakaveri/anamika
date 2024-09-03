/* eslint-disable @typescript-eslint/no-explicit-any */
import { useContext, useEffect } from "react";
import { CardHeader, MenuItem } from "@mui/material";
import { Select } from "mui-rff";
import { useDispatch, useSelector } from "react-redux";
import {
	getRunDatasetList,
	getRunDatasetListError,
	getRunDatasetListStatus,
	runGetDatasetList,
} from "@/store/getDatasetList/getDatasetListSlice";
import FullScreenLoader from "@/components/FullScreenLoader/FullScreenLoader";
import ErrorComponent from "@/pages/InferenceVisualizer/ErrorComponent";
import InfoIconContainer from "@/components/InfoIcon/InfoIconContainer";
import { FormValuesContext } from "..";
import DatasetPreview from "./DatasetPreview";

const DatasetPicker = () => {
	const dispatch = useDispatch();
	const datasetsStatus = useSelector(getRunDatasetListStatus);
	const datasetsError = useSelector(getRunDatasetListError);
	const datasets = useSelector(getRunDatasetList);
	const values: any = useContext(FormValuesContext);

	useEffect(() => {
		dispatch(runGetDatasetList());
	}, [dispatch]);

	return (
		<>
			{datasetsStatus === "pending" && <FullScreenLoader />}
			{datasetsStatus === "succeeded" && (
				<>
					<CardHeader title={"Select a dataset"} />
					<div className="formComponent">
						<Select
							required={true}
							label="Select a dataset"
							name="dataset_name"
							formControlProps={{ margin: "normal" }}
						>
							{datasets.map((dataset: any) => (
								<MenuItem
									value={dataset.real_name}
									key={dataset.real_name}
								>
									{dataset.nice_name}
								</MenuItem>
							))}
						</Select>
						{values.operations.includes("dp") ? (
							<InfoIconContainer
								tooltipText={`There are 2 types of suported datasets: 
									Spatio-Temporal data which contains attributes such as the location of a sensor (positional coordinates), and the timestamp of a record.
									Medical data which contains health-related records of individuals, along with direct identifiers and quasi identifiers 
								`}
							>
								<Select
									required={true}
									label="Select a dataset type"
									name="data_type"
									formControlProps={{ margin: "normal" }}
								>
									<MenuItem value="spatioTemporal" key={1}>
										Spatio-temporal
									</MenuItem>
									<MenuItem value="medical" key={2}>
										Medical
									</MenuItem>
								</Select>
							</InfoIconContainer>
						) : values.operations.includes("k_anonymize") ? (
							<InfoIconContainer tooltipText="This is a tooltip">
								<Select
									required={true}
									label="Select a dataset type"
									name="data_type"
									formControlProps={{ margin: "normal" }}
								>
									<MenuItem value="medical" key={2}>
										Medical
									</MenuItem>
								</Select>
							</InfoIconContainer>
						) : null}
					</div>
				</>
			)}
			{datasetsError === "failed" && (
				<ErrorComponent message={datasetsError as string} />
			)}
			{values.data_type ? <DatasetPreview /> : null}
		</>
	);
};

export default DatasetPicker;

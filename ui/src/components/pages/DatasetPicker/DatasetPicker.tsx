/* eslint-disable @typescript-eslint/no-explicit-any */
import { useContext, useEffect } from "react";
import { CardHeader, FormLabel, MenuItem } from "@mui/material";
import { Select } from "mui-rff";
import { useDispatch, useSelector } from "react-redux";
import {
	getRunDatasetList,
	getRunDatasetListError,
	getRunDatasetListStatus,
	runGetDatasetList,
} from "@/store/getDatasetList/getDatasetListSlice";
import FullScreenLoader from "@/components/ReusableComponents/FullScreenLoader/FullScreenLoader";
import ErrorComponent from "@/components/ReusableComponents/components/ErrorComponent";
import InfoIconContainer from "@/components/ReusableComponents/InfoIcon/InfoIconContainer";
import { FormControlContext, FormValuesContext } from "@/components/pages";
import DatasetPreview from "./DatasetPreview/index";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import {
	decrement,
	increment,
	incrementByAmount,
} from "@/store/counter/counterSlice";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";

const DatasetPicker = () => {
	const dispatch = useDispatch();
	const datasetsStatus = useSelector(getRunDatasetListStatus);
	const datasetsError = useSelector(getRunDatasetListError);
	const datasets = useSelector(getRunDatasetList);
	const values: any = useContext(FormValuesContext);
	const form = useContext(FormControlContext);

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
						<FormLabel>Select a dataset</FormLabel>
						<Select
							required={true}
							name="dataset_name"
							formControlProps={{ margin: "normal" }}
							onClick={(event: any) => {
								if (
									event.target.innerText.includes("Medical")
								) {
									form.change("data_type", "medical");
								} else if (
									event.target.innerText.includes("ITMS")
								) {
									form.change("data_type", "spatioTemporal");
								}
							}}
						>
							{datasets.map((dataset: any, index) => (
								<MenuItem value={dataset.real_name} key={index}>
									{dataset.nice_name}
								</MenuItem>
							))}
						</Select>
						<FormLabel>Select a dataset type</FormLabel>
						<InfoIconContainer
							tooltipText={`There are 2 types of suported datasets: 
									Spatio-Temporal data which contains attributes such as the location of a sensor (positional coordinates), and the timestamp of a record.
									Medical data which contains health-related records of individuals, along with direct identifiers and quasi identifiers 
								`}
						>
							<Select
								required={true}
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
					</div>
				</>
			)}
			{datasetsError === "failed" && (
				<ErrorComponent message={datasetsError as string} />
			)}
			{values.data_type ? <DatasetPreview /> : null}

			<div className="buttons">
				<CustomButton
					startIcon={<ArrowBackIcon />}
					onClick={() => {
						dispatch(decrement());
					}}
				>
					Previous
				</CustomButton>
				{values.data_type ? (
					<CustomButton
						onClick={() => {
							if (values.operations.includes("dp")) {
								dispatch(increment());
							} else if (
								values.operations.includes("k_anonymize")
							) {
								dispatch(incrementByAmount(6));
							}
						}}
						endIcon={<ArrowForwardIcon />}
					>
						Next
					</CustomButton>
				) : null}
			</div>
		</>
	);
};

export default DatasetPicker;

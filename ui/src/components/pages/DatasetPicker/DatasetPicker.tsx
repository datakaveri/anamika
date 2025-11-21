/* eslint-disable @typescript-eslint/no-explicit-any */
import { useContext } from "react";
import {
	CardHeader,
	FormLabel,
	MenuItem,
	TextField,
	Select as MuiSelect,
	FormControl,
	Card,
	CardContent,
	Typography,
	Box,
} from "@mui/material";
import { Select } from "mui-rff";
import { useDispatch, useSelector } from "react-redux";
import {
	getCustomDatasetList,
	getCustomDatasetListStatus,
	getCustomDatasetListError,
	runGetCustomDatasetList,
} from "@/store/customDatasetList/customDatasetListSlice";
import { DatasetFile } from "@/store/customDatasetList/thunks/customDatasetListThunk";
import FullScreenLoader from "@/components/ReusableComponents/FullScreenLoader/FullScreenLoader";
import ErrorComponent from "@/components/ReusableComponents/components/ErrorComponent";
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
import "./styles.scss";

const DatasetPicker = () => {
	const dispatch = useDispatch();
	const datasetsStatus = useSelector(getCustomDatasetListStatus);
	const datasetsError = useSelector(getCustomDatasetListError);
	const datasets = useSelector(getCustomDatasetList);
	const values: any = useContext(FormValuesContext);
	const form = useContext(FormControlContext);

	// Extract data_type from filename by removing all extensions
	const extractDataType = (filename: string): string => {
		// Remove all extensions like .csv, .sqlite, .enc, etc.
		// Example: "abc.csv" -> "abc", "abc.csv.enc" -> "abc"
		return filename.split(".")[0];
	};

	// Get display name for dataset (nice_name if available, otherwise real_name)
	const getDatasetDisplayName = (dataset: DatasetFile): string => {
		return dataset.nice_name || dataset.real_name;
	};

	const handleFetchDatasets = () => {
		if (values.fetch_url && values.dataset_type) {
			dispatch(
				runGetCustomDatasetList({
					url: values.fetch_url,
				}),
			);
		}
	};

	return (
		<>
			<CardHeader title={"Configure Dataset Source"} />

			<div className="formComponent">
				<Box className="dataset-picker-container">
					{/* Dataset URL and Type Configuration */}
					<Card elevation={2} className="dataset-input-card">
						<CardContent>
							<Typography variant="h6" gutterBottom>
								Step 1: Configure Dataset Source
							</Typography>

							{/* Dataset URL Input */}
							<FormLabel className="dataset-form-label">
								Dataset Fetch URL
							</FormLabel>
							<TextField
								fullWidth
								variant="outlined"
								placeholder="Enter dataset fetch URL (e.g., https://example.com/api)"
								value={values.fetch_url || ""}
								onChange={(e) =>
									form.change("fetch_url", e.target.value)
								}
								className="dataset-text-field"
							/>

							{/* Dataset Type Selector */}
							<FormLabel className="dataset-form-label">
								Dataset Type
							</FormLabel>
							<FormControl
								fullWidth
								className="dataset-type-selector"
							>
								<MuiSelect
									value={values.dataset_type || ""}
									onChange={(e) =>
										form.change(
											"dataset_type",
											e.target.value,
										)
									}
									displayEmpty
								>
									<MenuItem value="" disabled>
										Select dataset type
									</MenuItem>
									<MenuItem value="csv">CSV</MenuItem>
									<MenuItem value="sqlite">SQLite</MenuItem>
								</MuiSelect>
							</FormControl>

							{/* Fetch Button */}
							<Box sx={{ width: "100%" }}>
								<CustomButton
									onClick={handleFetchDatasets}
									disabled={
										!values.fetch_url ||
										!values.dataset_type
									}
									className="fetch-datasets-button"
								>
									Fetch Dataset
								</CustomButton>
							</Box>
						</CardContent>
					</Card>

					{/* Dataset List Section */}
					{values.fetch_url && (
						<>
							{datasetsStatus === "pending" && (
								<FullScreenLoader />
							)}

							{datasetsStatus === "succeeded" &&
								datasets &&
								datasets.length > 0 &&
								(values.dataset_type === "csv" ||
									values.dataset_type === "sqlite") && (
									<Card
										elevation={2}
										className="dataset-input-card"
									>
										<CardContent>
											<Typography
												variant="h6"
												gutterBottom
											>
												Step 2: Select Dataset
											</Typography>

											<FormLabel className="dataset-form-label">
												Available Datasets
											</FormLabel>
											<Select
												required={true}
												name="dataset_name"
												formControlProps={{
													margin: "normal",
												}}
											>
												{datasets.map(
													(
														dataset: DatasetFile,
														index: number,
													) => (
														<MenuItem
															value={dataset.real_name}
															key={index}
															onClick={() => {
																// Extract data_type from real_name (e.g., "abc.csv" -> "abc", "abc.csv.enc" -> "abc")
																const dataType =
																	extractDataType(
																		dataset.real_name,
																	);
																form.change(
																	"data_type",
																	dataType,
																);
															}}
														>
															{getDatasetDisplayName(dataset)}
														</MenuItem>
													),
												)}
											</Select>
										</CardContent>
									</Card>
								)}

							{datasetsStatus === "succeeded" &&
								datasets &&
								datasets.length === 0 && (
									<Box className="no-datasets-message">
										<Typography variant="body1">
											No datasets found for the specified
											URL and type.
										</Typography>
									</Box>
								)}

							{datasetsStatus === "failed" && (
								<ErrorComponent
									message={datasetsError as string}
								/>
							)}
						</>
					)}

					{/* Dataset Preview */}
					{values.dataset_name ? <DatasetPreview /> : null}
				</Box>
			</div>

			{/* Navigation Buttons */}
			<div className="buttons">
				<CustomButton
					startIcon={<ArrowBackIcon />}
					onClick={() => {
						dispatch(decrement());
					}}
				>
					Previous
				</CustomButton>
				{values.dataset_name ? (
					<CustomButton
						onClick={() => {
							if (
								values.operations &&
								values.operations.includes("dp")
							) {
								dispatch(increment());
							} else {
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

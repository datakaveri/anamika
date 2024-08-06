import React, { useState, useEffect } from "react";
import { CardHeader, MenuItem } from "@mui/material";
import { Select } from "mui-rff";
import axios from "axios";
import { env } from "@/constants/environments";

const DatasetPicker = () => {
	// TODO: Change k-anon to other options
	const [datasets, setDatasets] = useState([]);

	useEffect(() => {
		fetchDatasets();
	}, []);

	const fetchDatasets = async () => {
		try {
			const response = await axios.get(`${env.url}/get_dataset_names`);

			const fetchedDatasets = response.data.map((file) => ({
				value: file,
				label: file,
			}));
			setDatasets(fetchedDatasets);
		} catch (error) {
			console.error("Error fetching datasets:", error);
		}
	};
	return (
		<>
			<CardHeader title={"Select a dataset"} />
			<div className="formComponent">
				<Select
					required={true}
					label="Select a dataset"
					name="dataset_name"
					formControlProps={{ margin: "normal" }}
				>
					{datasets.map((dataset) => (
						<MenuItem value={dataset.value} key={dataset.value}>
							{dataset.label}
						</MenuItem>
					))}
				</Select>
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
			</div>
		</>
	);
};

export default DatasetPicker;

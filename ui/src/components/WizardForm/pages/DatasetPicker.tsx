import React, { useEffect, useState } from "react";
import { CardHeader, MenuItem } from "@mui/material";
import { Select } from "mui-rff";
import axios from "axios";

const DatasetPicker = () => {
	const [datasets, setDatasets] = useState([]);
	const [error, setError] = useState(null);

	useEffect(() => {
		const fetchDatasets = async () => {
			const username = 'provider';
			const password = 'EpiphanyDimlyDoorwayEconomic';
			const token = btoa(`${username}:${password}`);

			try {
				const response = await axios.get("https://authenclave.iudx.io/diffpriv_resource_server/uploads", {
					headers: {
						"Authorization": `Basic ${token}`
					}
				});
				setDatasets(response.data.files); 
			} catch (err) {
				console.error("Error fetching datasets:", err);
				setError(err.message);
			}
		};

		fetchDatasets();
	}, []);

	return (
		<>
			<CardHeader title={"Select a dataset"} />
			<div className="formComponent">
				<Select
					required={true}
					label="Select a dataset"
					name="data_type"
					formControlProps={{ margin: "normal" }}
				>
					{error && <MenuItem value="" disabled>{error}</MenuItem>}
					{datasets.map((dataset, index) => (
						<MenuItem value={dataset} key={index}>
							{dataset}
						</MenuItem>
					))}
				</Select>
			</div>
		</>
	);
};

export default DatasetPicker;

import { CardHeader, MenuItem } from "@mui/material";
import { Select } from "mui-rff";

const DatasetPicker = () => {
	// TODO: Change k-anon to other options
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

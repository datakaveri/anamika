/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { DataGrid, GridToolbar } from "@mui/x-data-grid";
import { useSelector } from "react-redux";
import {
	getRunInference,
	getRunInferenceStatus,
} from "@/store/getInference/getInferenceSlice";

export const DataTable = () => {
	const columns = [];
	const rows = [];

	const getInferenceStatus = useSelector(getRunInferenceStatus);
	const getInferenceResponse = useSelector(getRunInference);

	if (getInferenceStatus === "succeeded") {
		Object.keys(getInferenceResponse.message[1].anonymized_output[0]).map(
			(el) => {
				if (el === "S.No") {
					columns.push({ field: el });
				}
			},
		);

		Object.keys(getInferenceResponse.message[1].anonymized_output[0]).map(
			(el) => {
				if (el !== "S.No") {
					columns.push({ field: el });
				}
			},
		);

		getInferenceResponse.message[1].anonymized_output.map((el, index) => {
			rows.push({
				...el,
				id: index,
			});
		});
	}

	return (
		<div style={{ height: "80vh", width: "100%", padding: "5px" }}>
			<DataGrid
				columns={columns}
				rows={rows}
				slots={{
					toolbar: GridToolbar,
				}}
			/>
		</div>
	);
};

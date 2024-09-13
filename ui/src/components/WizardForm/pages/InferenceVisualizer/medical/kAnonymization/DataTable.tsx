/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { DataGrid, GridToolbar } from "@mui/x-data-grid";
import { useSelector } from "react-redux";
import {
	getPipelineResponse,
	getPipelineStatus,
} from "@/store/pipeline/pipelineSlice";

export const DataTable = () => {
	const columns = [];
	const rows = [];

	const pipelineStatus = useSelector(getPipelineStatus);
	const pipelineResponse = useSelector(getPipelineResponse);

	if (pipelineStatus === "succeeded") {
		Object.keys(pipelineResponse.message[1].anonymized_output[0]).map(
			(el) => {
				if (el === "S.No") {
					columns.push({ field: el });
				}
			},
		);

		Object.keys(pipelineResponse.message[1].anonymized_output[0]).map(
			(el) => {
				if (el !== "S.No") {
					columns.push({ field: el });
				}
			},
		);

		pipelineResponse.message[1].anonymized_output.map((el, index) => {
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

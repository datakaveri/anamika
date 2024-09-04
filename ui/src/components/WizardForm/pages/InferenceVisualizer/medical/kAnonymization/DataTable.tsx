/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import { DataGrid, GridToolbar } from "@mui/x-data-grid";
import data from "@/assets/PipelineOutput/anonymized_output.json";

export const DataTable = () => {
	const columns = [];
	const rows = [];

	Object.keys(data.anonymized_output[0]).map((el) => {
		columns.push({ field: el });
	});

	data.anonymized_output.map((el, index) => {
		rows.push({
			...el,
			id: index,
		});
	});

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

/* eslint-disable @typescript-eslint/no-explicit-any */
import { DataGrid, GridColDef, GridToolbar } from "@mui/x-data-grid";
import { useSelector } from "react-redux";
import {
	getPipelineResponse,
	getPipelineStatus,
} from "@/store/pipeline/pipelineSlice";

export const DataTable = () => {
	const pipelineResponse = useSelector(getPipelineResponse);
	const pipelineResponseStatus = useSelector(getPipelineStatus);

	const columns: GridColDef<any>[] = [];
	const rows: any[] = [];

	if (pipelineResponseStatus === "succeeded") {
		Object.keys(pipelineResponse.data[0]).map((el) => {
			columns.push({ field: el });
		});

		pipelineResponse.data.map((el: any, index: number) => {
			rows.push({
				...el,
				id: index,
			});
		});
	}

	return (
		<div style={{ height: 500, width: "100%" }}>
			{pipelineResponseStatus === "succeeded" ? (
				<DataGrid
					columns={columns}
					rows={rows}
					slots={{
						toolbar: GridToolbar,
					}}
				/>
			) : null}
		</div>
	);
};

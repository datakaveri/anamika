/* eslint-disable @typescript-eslint/no-explicit-any */
import { DataGrid, GridColDef, GridToolbar } from "@mui/x-data-grid";

interface Props {
	dataObject: object[];
	numberOfRows?: number;
}

export const DataTable = ({ dataObject, numberOfRows }: Props) => {
	const columns: GridColDef<any>[] = [];
	const rows: any[] = [];

	// ? If there is a S. No, we will be pushing it first
	Object.keys(dataObject[0]).map((el) => {
		if (el === "S.No") {
			columns.push({ field: el });
		}
	});

	Object.keys(dataObject[0]).map((el) => {
		if (el !== "S.No") {
			columns.push({ field: el });
		}
	});

	dataObject.slice(0, numberOfRows).map((el: any, index: number) => {
		rows.push({
			...el,
			id: index,
		});
	});

	return (
		<div style={{ height: "80vh", width: "100%" }}>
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

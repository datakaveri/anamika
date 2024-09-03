/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import { DataGrid, GridToolbar } from "@mui/x-data-grid";
import data from "@/assets/PipelineOutput/Download_JSON_inference_for_a_dataset-1722590867920.json";

export const DataTable = () => {
  const columns = [];
  const rows = [];

  Object.keys(data.output[0]).map((el) => {
    columns.push({ field: el });
  });

  data.output.map((el, index) => {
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

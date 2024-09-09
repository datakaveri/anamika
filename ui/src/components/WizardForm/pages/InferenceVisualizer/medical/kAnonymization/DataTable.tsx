/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { DataGrid, GridToolbar } from "@mui/x-data-grid";
import { useDispatch, useSelector } from "react-redux";
import { useEffect } from "react";
import {
	getPipelineResponse,
	getPipelineStatus,
	runPipeline,
} from "@/store/pipeline/pipelineSlice";

export const DataTable = () => {
	const columns = [];
	const rows = [];

	const dispatch = useDispatch();
	const pipelineStatus = useSelector(getPipelineStatus);
	const pipelineResponse = useSelector(getPipelineResponse);

	useEffect(() => {
		const config = {
			operations: ["suppress", "pseudonymize", "k_anonymize"],
			dataset_name: "Medical_Data_new.csv",
			data_type: "medical",
			medical: {
				suppress: ["Date of Birth", "Address"],
				pseudonymize: ["Name", "Patient ID"],
				generalize: ["Age", "PIN Code", "Height", "Weight"],
				insensitive_columns: [
					"S.No",
					"Patient ID",
					"Name",
					"Gender",
					"Test Result",
					"Blood Pressure",
				],

				k_anonymize: {
					k: 50,
				},
				allow_record_suppression: "True",
			},
		};
		dispatch(runPipeline(config));
	}, [dispatch]);

	if (pipelineStatus === "succeeded") {
		Object.keys(pipelineResponse.message[0]).map((el) => {
			columns.push({ field: el });
		});

		pipelineResponse.message.map((el, index) => {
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

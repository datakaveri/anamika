import axios from "axios";
import { env } from "../../../constants/environments";

export const runPipelineApi = async () => {
	const headers = {
		"content-type": "application/json",
	};

	const data = {
		suppress: [
			"Patient ID",
			"Date of Birth",
			"Gender",
			"Address",
			"ZIP Code",
			"Medication",
			"Lab Results",
		],
		pseudonymize: "Name",
		dp_aggregation: "Hashed Value",
		dp_query: "Diagnosis",
		dp_epsilon: 0.1,
	};

	const res = await axios({
		url: env.url,
		method: "post",
		headers: headers,
		data,
	});

	return res.data;
};

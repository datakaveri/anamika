import axios from "axios";
import { arx_url, env } from "@/constants/environments";

export const runPipelineApi = async (requestBody: object) => {
	const headers = {
		"content-type": "application/json",
	};

	console.log(requestBody);

	if (requestBody["data_type"] === "spatioTemporal") {
		console.log("spatioTemporal");
		const res = await axios({
			url: `${env.url}/run_pipeline`,
			method: "post",
			headers: headers,
			data: requestBody,
		});
		return res.data;
	} else {
		console.log();

		const res = await axios({
			method: "GET",
			url: `${arx_url.url}`,
			params: {
				k: requestBody["medical"]["k_anonymize"]["k"].toString(),
				suppress_columns: requestBody["medical"]["suppress"].toString(),
				pseudonymize_columns:
					requestBody["medical"]["pseudonymize"].toString(),
				insensitive_columns:
					requestBody["medical"]["insensitive_columns"].toString(),
				allow_record_suppression:
					requestBody["medical"][
						"allow_record_suppression"
					].toString(),
			},
		});

		return res.data;
	}
};

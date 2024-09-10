import axios from "axios";
import { arx_url, env } from "@/constants/environments";

export const runPipelineApi = async (requestBody: object) => {
	const headers = {
		"content-type": "application/json",
	};

	if (requestBody["data_type"] === "spatioTemporal") {
		const res = await axios({
			url: `${env.url}/run_dp_pipeline`,
			method: "post",
			headers: headers,
			data: requestBody,
		});
		return res.data;
	} else {
		const res = await axios({
			url: `${env.url}/run_k_anon_pipeline`,
			method: "post",
			headers: headers,
			data: requestBody,
		});

		return res.data;
	}
};

import axios from "axios";
import { env } from "@/environments/environments";

export const runPipelineApi = async (requestBody: object) => {
	const headers = {
		"content-type": "application/json",
	};

	if (requestBody["operations"].includes("dp")) {
		const res = await axios({
			url: `${env.url}/run_dp_pipeline`,
			method: "post",
			headers: headers,
			data: requestBody,
		});
		return res.data;
	} else if (requestBody["operations"].includes("chunking")) {
		const res = await axios({
			url: `${env.url}/run_chunkanon_pipeline`,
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

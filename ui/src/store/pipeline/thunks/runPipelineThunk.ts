import axios from "axios";
import { tee_url } from "@/environments/environments";

export const runPipelineApi = async (requestBody: object) => {
	const headers = {
		"content-type": "application/json",
	};

	if (requestBody["operations"].includes("dp")) {
		const res = await axios({
			url: `${tee_url.url}/run_dp_pipeline`,
			method: "post",
			headers: headers,
			data: requestBody,
		});
		return res.data;
	} else if (requestBody["operations"].includes("SKALD")) {
		const res = await axios({
			url: `${tee_url.url}/run_chunkanon_pipeline`,
			method: "post",
			headers: headers,
			data: requestBody,
		});

		return res.data;
	} else {
		const res = await axios({
			url: `${tee_url.url}/run_k_anon_pipeline`,
			method: "post",
			headers: headers,
			data: requestBody,
		});
		return res.data;
	}
};

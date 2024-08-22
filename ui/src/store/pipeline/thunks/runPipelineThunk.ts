import axios from "axios";
import { env, create_job_env } from "@/constants/environments";

export const runPipelineApi = async (requestBody: object) => {
	const headers = {
		"content-type": "application/json",
	};

	const res = await axios({
		url: `${env.url}/run_pipeline`,
		method: "post",
		headers: headers,
		data: requestBody,
	});

	return res.data;
};

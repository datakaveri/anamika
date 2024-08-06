import axios from "axios";
import { env, create_job_env } from "@/constants/environments";

export const runPipelineApi = async (requestBody: object) => {
	const headers = {
		"content-type": "application/json",
	};

	const data = {
		...requestBody,
		k: requestBody.k ? Number(requestBody.k) : undefined,
		min_bin_value: requestBody.min_bin_value
			? Number(requestBody.min_bin_value)
			: undefined,
		max_bin_value: requestBody.max_bin_value
			? Number(requestBody.max_bin_value)
			: undefined,
		dp_epsilon_step: requestBody.dp_epsilon_step
			? Number(requestBody.dp_epsilon_step)
			: undefined,
	};

	const res = await axios({
		url: `${env.url}/save_config`,
		method: "post",
		headers: headers,
		data,
	})
		.then((response) => {
			if (response.status === 200) {
				// Manually handle the redirect
				window.location.href = `${create_job_env.url}`;
			}
		})
		.catch((error) => {
			console.error("Error:", error);
		});
	return res;
};

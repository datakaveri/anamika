import axios from "axios";
import { env } from "@/environments/environments";

export const runTeePipelineApi = async (requestBody: object) => {
	const headers = {
		"content-type": "application/json",
	};

	await axios({
		url: `${env.url}/save_config`,
		method: "post",
		headers: headers,
		data: requestBody,
	})
		.then((response) => {
			if (response.status === 200) {
				// Manually handle the redirect
				console.log("submitted");
				// window.open(`${create_job_env.url}`, "_blank");
				// window.location.href = `${inference_visualizer.url}`;
			}
		})
		.catch((error) => {
			console.error("Error:", error);
		});
};

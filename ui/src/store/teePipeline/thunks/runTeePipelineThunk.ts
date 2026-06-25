import axios from "axios";
import { tee_url } from "@/environments/environments";

export const runTeePipelineApi = async (requestBody: object) => {
	const headers = {
		"content-type": "application/json",
	};

	await axios({
		url: `${tee_url.url}/save_config`,
		method: "post",
		headers: headers,
		data: requestBody,
	})
		.then((response) => {
			if (response.status === 200) {
				console.log("submitted");
			}
		})
		.catch((error) => {
			console.error("Error:", error);
		});
};

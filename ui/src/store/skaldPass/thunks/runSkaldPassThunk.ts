import axios from "axios";
import { env } from "@/environments/environments";

export const runSkaldPassApi = async (requestBody: object) => {
	const res = await axios({
		url: `${env.url}/run_chunkanon_pipeline`,
		method: "post",
		headers: { "content-type": "application/json" },
		data: requestBody,
	});
	return res.data;
};

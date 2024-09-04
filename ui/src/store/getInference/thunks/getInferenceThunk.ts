import {
	auth_enclave_auth,
	auth_enclave_url,
} from "@/environments/environments";
import axios from "axios";

export const getInferenceApi = async () => {
	const fileName = 'suratITMS_data_csv.csv'
	const options = {
		method: "GET",
		url: `${auth_enclave_url}/inference/${fileName}`,
		headers: {
			// Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/png,image/svg+xml,*/*;q=0.8",
			// "Accept-Language": "en-US,en;q=0.5",
			// "Accept-Encoding": "gzip, deflate, br, zstd",
			// Connection: "keep-alive",
			// "Upgrade-Insecure-Requests": "1",
			// "Sec-Fetch-Dest": "document",
			// "Sec-Fetch-Mode": "navigate",
			// "Sec-Fetch-Site": "cross-site",
			// Priority: "u=0, i",
			Authorization: auth_enclave_auth,
		},
	};

	const res = await axios(options);

	return res.data;
};

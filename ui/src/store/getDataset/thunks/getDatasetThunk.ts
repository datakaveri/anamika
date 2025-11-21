import axios from "axios";
import {
	//auth_enclave_auth,
	auth_enclave_url,
} from "@/environments/environments";

export const getDatasetApi = async (datasetName: string) => {
	const headers = {
		"content-type": "application/json",
		//Authorization: auth_enclave_auth,
	};

	const res = await axios({
		url: `${auth_enclave_url}/summary/${datasetName}`,
		method: "get",
		headers: headers,
	});

	return res.data;
};

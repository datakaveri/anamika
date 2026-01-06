import axios from "axios";
import { tee_url } from "@/environments/environments";
import { OutputResponse } from "../outputSlice";

export const fetchOutputApi = async (): Promise<OutputResponse> => {
	const headers = {
		"content-type": "application/json",
	};

	try {
		const res = await axios({
			url: `${tee_url.url}/enclave/status`,
			method: "get",
			headers: headers,
		});
		return res.data;
	} catch (error: any) {
		if (error.response?.data) {
			return error.response.data;
		}
		throw error;
	}
};

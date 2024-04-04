import axios from "axios";
import { env } from "../../../constants/environments";

export const getDatasetApi = async () => {
	const headers = {
		"content-type": "application/json",
	};

	const res = await axios({
		url: `${env.url}/get_dataset`,
		method: "get",
		headers: headers,
	});

	return res.data;
};

import axios from "axios";
import { tee_url } from "@/environments/environments";

export const getDatasetListApi = async () => {
	const response = await axios.get(`${tee_url.url}/get_dataset_names`);

	return response.data;
};

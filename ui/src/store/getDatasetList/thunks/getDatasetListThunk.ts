import axios from "axios";
import { env } from "@/environments/environments";

export const getDatasetListApi = async () => {
	const response = await axios.get(`${env.url}/get_dataset_names`);

	return response.data;
};

import axios from "axios";

export interface FetchDatasetsParams {
	url: string;
}

export const getCustomDatasetListApi = async (params: FetchDatasetsParams) => {
	const response = await axios.get(`${params.url}`, {
	});

	return response.data.result;
};


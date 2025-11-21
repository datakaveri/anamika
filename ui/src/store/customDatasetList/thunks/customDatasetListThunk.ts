import axios from "axios";

export interface FetchDatasetsParams {
	url: string;
}

export interface DatasetFile {
	nice_name: string | null;
	real_name: string;
}

export interface FetchDatasetsResponse {
	files: DatasetFile[];
}

export const getCustomDatasetListApi = async (params: FetchDatasetsParams) => {
	const response = await axios.get<FetchDatasetsResponse>(`${params.url}/uploads`, {
		headers: {
			"Content-Type": "application/json",
		},
	});

	return response.data.files;
};

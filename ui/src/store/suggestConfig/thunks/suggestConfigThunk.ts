import axios from "axios";
import {
	SuggestConfigRequest,
	SuggestConfigResponse,
} from "@/types/suggestConfigTypes";

const SUGGEST_CONFIG_URL =
	import.meta.env.DEV
		? "/suggest-config"
		: "https://flowgate.iudx.org.in/suggest-config";

export const suggestConfig = async (
	payload: SuggestConfigRequest | File,
): Promise<SuggestConfigResponse> => {
	let data: FormData | SuggestConfigRequest;
	let contentType: string;

	if (payload instanceof File) {
		const formData = new FormData();
		formData.append("file", payload);
		data = formData;
		contentType = "multipart/form-data";
	} else {
		data = payload;
		contentType = "application/json";
	}

	const res = await axios({
		url: SUGGEST_CONFIG_URL,
		method: "post",
		headers: { "content-type": contentType },
		data,
	});

	return res.data;
};

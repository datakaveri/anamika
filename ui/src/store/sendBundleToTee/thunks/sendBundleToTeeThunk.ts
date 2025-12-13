import axios from "axios";
import { tee_url } from "@/environments/environments";

export interface BundlePayload {
	bundle: object | string;
}

export const sendBundleToTeeApi = async (bundle: string | object): Promise<void> => {
	const headers = {
		"content-type": "application/json",
	};

	let bundleData: object;
	if (typeof bundle === 'string') {
		try {
			bundleData = JSON.parse(bundle);
		} catch (e) {
			throw new Error('Invalid bundle JSON format');
		}
	} else {
		bundleData = bundle;
	}

	await axios({
		url: `${tee_url.url}/enclave/bundle/upload`,
		method: "post",
		headers: headers,
		data: bundleData,
	});
};


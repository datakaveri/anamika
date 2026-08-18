import axios from "axios";
import { tee_url } from "@/environments/environments";

export interface BundlePayload {
	bundle: object | string;
}

/**
 * Send the encrypted config bundle to the enclave.
 *
 * The Bearer token is required: the middleware derives the caller's `sub` from
 * it and forwards it to the enclave as X-User-Sub, which the enclave compares
 * against the user who created the referenced upload session. Without it the
 * request is rejected with "Missing authenticated caller identity".
 *
 * This applies to every flow, not just direct upload — the ownership check runs
 * on all bundle submissions.
 */
export const sendBundleToTeeApi = async (
	bundle: string | object,
	accessToken: string | null
): Promise<void> => {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (accessToken) {
		headers.Authorization = `Bearer ${accessToken}`;
	}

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

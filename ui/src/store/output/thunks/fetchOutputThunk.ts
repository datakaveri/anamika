import axios from "axios";
import { tee_url } from "@/environments/environments";
import { OutputResponse } from "../outputSlice";

/** A body is only a real status payload if it carries a recognisable `status`. */
function isStatusPayload(data: unknown): data is OutputResponse {
	return (
		typeof data === "object" &&
		data !== null &&
		typeof (data as { status?: unknown }).status === "string"
	);
}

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
		if (!isStatusPayload(res.data)) {
			throw new Error("The status endpoint returned an unexpected response.");
		}
		return res.data;
	} catch (error: any) {
		// An error body is only useful if it is actually a status payload. A gateway
		// failure returns an nginx HTML page, and returning that verbatim used to
		// leave the Output page showing "No output data available. Please run the
		// pipeline first." — telling the user to re-run a pipeline that had already
		// succeeded, and hiding the fact that the server was unreachable.
		if (isStatusPayload(error.response?.data)) {
			return error.response.data;
		}

		const code = error.response?.status;
		if (code === 502 || code === 503 || code === 504) {
			throw new Error(
				`The enclave status service is unreachable (HTTP ${code}). Your run may still have completed — retry in a moment.`
			);
		}
		if (code) {
			throw new Error(`Could not read the run status (HTTP ${code}).`);
		}
		throw new Error(
			error?.message
				? `Could not reach the enclave status service: ${error.message}`
				: "Could not reach the enclave status service."
		);
	}
};

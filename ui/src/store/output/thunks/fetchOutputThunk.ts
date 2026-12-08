import axios from "axios";
import { describeApiError, isServiceUnavailable } from "@/utils/apiError";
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

		// The run itself may well have finished — only the status read failed —
		// so say that, instead of a status code or axios's "Network Error".
		if (isServiceUnavailable(error)) {
			throw new Error(
				"The run status service is not available currently. Your run may still have completed — please retry in a moment."
			);
		}
		throw new Error(
			describeApiError(error, {
				service: "The run status service",
				fallback: "Could not read the run status. Please retry in a moment.",
			})
		);
	}
};

import axios from "axios";
import { auth_backend_url } from "@/environments/environments";

export interface SendJwtsToAuthBackendPayload {
	accessToken: string | null;
	jwts: string[];
}

export const sendJwtsToAuthBackendApi = async (
	accessToken: string,
	jwts: string[]
): Promise<void> => {
	await axios.post(
		`${auth_backend_url}/maa-audit`,
		{ jwts },
		{
			headers: {
				Authorization: `Bearer ${accessToken}`,
				"Content-Type": "application/json",
			},
		}
	);
};

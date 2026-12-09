import axios from "axios";
import { tee_url } from "@/environments/environments";

export interface FreshJwtApiResponse {
	jwt: string;
	title: string;
}

export interface FreshJwtResponse {
	jwt: string;
	title: string;
}

export const fetchFreshJwtApi = async (): Promise<FreshJwtResponse> => {
	try {
		const res = await axios.get<FreshJwtApiResponse>(`${tee_url.url}/enclave/jwt/fresh`);
		if (!res.data?.jwt) {
			throw new Error('JWT not found in response');
		}
		return {
			jwt: res.data.jwt,
			title: res.data.title || 'Success',
		};
	} catch (error: any) {
		if (axios.isAxiosError(error)) {
			const message = error.response?.data?.message || error.message || 'Failed to fetch fresh JWT';
			throw new Error(message);
		}
		throw new Error(`Failed to fetch fresh JWT: ${error.message || 'Unknown error'}`);
	}
};

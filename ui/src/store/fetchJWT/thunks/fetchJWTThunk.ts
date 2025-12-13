import axios from "axios";
import { tee_url } from "@/environments/environments";

export interface JwtApiResponse {
	jwt?: string;
	title: string;
	description?: string;
}

export interface JwtFetchResult {
	jwt: string | null;
	isReady: boolean;
	message?: string;
}

export const getJwtFromTeeApi = async (): Promise<JwtFetchResult> => {
	try {
		const res = await axios.get<JwtApiResponse>(`${tee_url.url}/enclave/jwt`);
		
		if (res.data?.jwt) {
			return {
				jwt: res.data.jwt,
				isReady: true,
				message: res.data.title || 'JWT token retrieved successfully',
			};
		}
		
		return {
			jwt: null,
			isReady: false,
			message: res.data?.description || res.data?.title || 'JWT token not available yet',
		};
	} catch (error: any) {
		if (axios.isAxiosError(error) && error.response?.status === 404) {
			const errorData = error.response.data as JwtApiResponse | undefined;
			return {
				jwt: null,
				isReady: false,
				message: errorData?.description || errorData?.title || 'JWT token not available yet. Deployment in progress...',
			};
		}
		
		throw new Error(`Failed to fetch JWT: ${error.message || 'Unknown error'}`);
	}
};

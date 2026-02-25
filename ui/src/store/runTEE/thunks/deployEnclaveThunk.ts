import axios from "axios";
import { tee_url } from "@/environments/environments";

export interface DeployEnclaveResponse {
	title: string;
	description: string;
}

export const deployEnclaveApi = async (isDPFlow: boolean): Promise<DeployEnclaveResponse> => {
	try {
		const body = { application: isDPFlow ? "dp" : "SKALD" };
		const res = await axios.post<DeployEnclaveResponse>(
			`${tee_url.url}/enclave/deploy`,
			body,
			{
				headers: {
					"Content-Type": "application/json",
				},
			}
		);
		
		return res.data;
	} catch (error: any) {
		if (axios.isAxiosError(error)) {
			if (error.response?.status === 400) {
				throw new Error(error.response.data?.description || 'Application is already running');
			}
			throw new Error(error.response?.data?.description || `Failed to deploy enclave: ${error.message}`);
		}
		throw new Error(`Failed to deploy enclave: ${error.message || 'Unknown error'}`);
	}
};


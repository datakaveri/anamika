import axios from "axios";
import { tee_url } from "@/environments/environments";

export interface DeployEnclaveResponse {
	title: string;
	description: string;
}

// Enclave application identifiers the TEE / middleware expects at /enclave/deploy.
// These are an allow-list on the middleware — a value it doesn't recognise comes
// back as 400 {"description":"Invalid application field"}, so they must match the
// server's spelling exactly, not the pipeline's internal name.
//
// SKALD_DICOM is a SKALD variant pulled as a separate (large) application for DICOM input.
// SKALD_IMAGE de-identifies photographs (plates, people, camera watermarks).
// NOTE: SKALD_IMAGE follows the SKALD/SKALD-DICOM casing convention. The image
// pipeline's own config is named "skald-image" lowercase, but that is the
// pipeline name, not necessarily the deploy identifier — confirm with the TEE
// team and change this one line if they differ.
export const ENCLAVE_APP = {
	DP: "dp",
	SKALD: "SKALD",
	SKALD_DICOM: "SKALD-DICOM",
	SKALD_IMAGE: "SKALD-IMAGE",
} as const;

export type EnclaveApplication = (typeof ENCLAVE_APP)[keyof typeof ENCLAVE_APP];

export const deployEnclaveApi = async (
	application: EnclaveApplication
): Promise<DeployEnclaveResponse> => {
	try {
		const body = { application };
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


import axios from "axios";
import { tee_url, PRIVACY_MOCK } from "@/environments/environments";
import { Phase1Result } from "@/types/privacyAssistantTypes";
import { MOCK_PHASE1, MOCK_PHASE1_STANDARD } from "../mockData";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const isStandardDataset = (nameOrUrl: string) =>
	nameOrUrl.toLowerCase().includes("standard");

export const scanCsvApi = async (file: File): Promise<Phase1Result> => {
	if (PRIVACY_MOCK) {
		await delay(1400);
		const base = isStandardDataset(file.name) ? MOCK_PHASE1_STANDARD : MOCK_PHASE1;
		const prefix = isStandardDataset(file.name) ? "mock-standard" : "mock-mismatch";
		return { ...base, session_id: `${prefix}-${Date.now()}` };
	}
	const formData = new FormData();
	formData.append("file", file);
	const res = await axios({
		url: `${tee_url.url}/privacy/scan`,
		method: "post",
		headers: { "content-type": "multipart/form-data" },
		data: formData,
	});
	return res.data;
};

export const scanUrlApi = async (datasetUrl: string): Promise<Phase1Result> => {
	if (PRIVACY_MOCK) {
		await delay(1400);
		const base = isStandardDataset(datasetUrl) ? MOCK_PHASE1_STANDARD : MOCK_PHASE1;
		const prefix = isStandardDataset(datasetUrl) ? "mock-standard" : "mock-mismatch";
		return { ...base, session_id: `${prefix}-${Date.now()}` };
	}
	const res = await axios({
		url: `${tee_url.url}/privacy/scan`,
		method: "post",
		headers: { "content-type": "application/json" },
		data: { dataset_url: datasetUrl },
	});
	return res.data;
};

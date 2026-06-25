import axios from "axios";
import { tee_url, PRIVACY_MOCK } from "@/environments/environments";
import { Phase2Result } from "@/types/privacyAssistantTypes";
import { MOCK_PHASE2, MOCK_PHASE2_STANDARD } from "../mockData";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const suggestPrivacyApi = async (
	sessionId: string,
	confirmedIdentifiers: string[]
): Promise<Phase2Result> => {
	if (PRIVACY_MOCK) {
		await delay(1200);
		const base = sessionId.startsWith("mock-standard") ? MOCK_PHASE2_STANDARD : MOCK_PHASE2;
		return { ...base, session_id: sessionId };
	}
	const res = await axios({
		url: `${tee_url.url}/privacy/suggest`,
		method: "post",
		headers: { "content-type": "application/json" },
		data: { session_id: sessionId, confirmed_identifiers: confirmedIdentifiers },
	});
	return res.data;
};

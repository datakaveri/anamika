import axios from "axios";
import { tee_url, PRIVACY_MOCK, privacy_timeouts } from "@/environments/environments";
import { Phase2Result } from "@/types/privacyAssistantTypes";
import { MOCK_PHASE2, MOCK_PHASE2_STANDARD } from "../mockData";
import { normalisePhase2Result } from "@/utils/normalisePrivacyResult";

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
		timeout: privacy_timeouts.suggestMs,
	});
	// The service omits every empty bucket, so this is not the full shape — see
	// normalisePhase2Result. Filling it here means no reducer, selector or view
	// has to know that.
	return normalisePhase2Result(res.data, sessionId);
};

import axios from "axios";
import { tee_url, PRIVACY_MOCK, privacy_timeouts } from "@/environments/environments";
import { describeApiError, PRIVACY_ASSISTANT } from "@/utils/apiError";
import { ChatResponse } from "@/types/privacyAssistantTypes";
import { MOCK_CHAT, MOCK_CHAT_REPLIES } from "../mockData";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const privacyChatApi = async (
	sessionId: string,
	message: string,
	blobUrl?: string,
	username?: string,
): Promise<ChatResponse> => {
	if (PRIVACY_MOCK) {
		await delay(800);
		return MOCK_CHAT_REPLIES[message.trim()] ?? MOCK_CHAT;
	}
	try {
		const res = await axios({
			url: `${tee_url.url}/privacy/chat`,
			method: "post",
			headers: { "content-type": "application/json" },
			data: {
				session_id: sessionId,
				message,
				...(blobUrl   && { blob_url: blobUrl }),
				...(username  && { username }),
			},
			timeout: privacy_timeouts.chatMs,
		});
		return res.data;
	} catch (error) {
		// The middleware answers a chat with no scan session as
		//   404 {"error":"SESSION_NOT_FOUND","message":"Session not found or expired."}
		// and describeApiError shows that body message as-is; a VM that is down
		// (no answer, 502/503, CHAT_UNAVAILABLE) becomes the standard
		// "Privacy Assistant is not available currently" sentence.
		throw new Error(describeApiError(error, { service: PRIVACY_ASSISTANT }));
	}
};

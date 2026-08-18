import axios from "axios";
import { tee_url, PRIVACY_MOCK } from "@/environments/environments";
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
	});
	return res.data;
};

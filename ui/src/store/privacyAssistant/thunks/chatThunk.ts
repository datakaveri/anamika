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
		});
		return res.data;
	} catch (error) {
		throw new Error(describeChatFailure(error));
	}
};

/**
 * Turn a failed chat call into something worth showing the user.
 *
 * Axios's own message is "Request failed with status code 404", which throws away
 * the only useful part of the response. The middleware answers a chat with no
 * scan session as:
 *
 *   404 {"error":"SESSION_NOT_FOUND","message":"Session not found or expired."}
 *
 * so the body says exactly what is wrong and the axios message does not. Two
 * body shapes are handled because the two backends disagree: the middleware uses
 * {error, message}, the job API uses {title, description}.
 */
function describeChatFailure(error: unknown): string {
	if (axios.isAxiosError(error)) {
		const data = error.response?.data as
			| { error?: string; message?: string; title?: string; description?: string }
			| undefined;
		const fromBody = data?.message || data?.description || data?.title;
		if (fromBody) return fromBody;
		if (!error.response) {
			return "The privacy assistant service could not be reached.";
		}
		return `The privacy assistant service returned ${error.response.status}.`;
	}
	return error instanceof Error ? error.message : "The chat request failed.";
}

import axios from "axios";
import { auth_backend_url } from "@/environments/environments";

/**
 * Silent renewal against p3dx-aaa.
 *
 * The SSO flow already hands us `refresh_token` and `expires_in` in the callback
 * fragment — they were simply never consumed. The access token is a Keycloak
 * default ~5 minutes, so without this a logged-in user's API calls begin failing
 * a few minutes into a session with no redirect and no message.
 *
 * Field names are read defensively: the callback route and the chooser route
 * disagree on `auth_access_token` vs `access_token`, so a renewal response that
 * follows either convention is accepted rather than silently yielding no token.
 */

export interface RenewedTokens {
	access_token: string;
	refresh_token?: string;
}

/** Renew this far ahead of expiry, so an in-flight request cannot straddle it. */
export const RENEW_LEAD_MS = 60_000;

/** Backoff for transient failures. Length also caps the number of retries. */
export const TRANSIENT_BACKOFF_MS = [5_000, 15_000, 45_000];

/** A 2xx that carried no usable token — retrying cannot fix this. */
export class RefreshProtocolError extends Error {}

/**
 * Whether a failed renewal is worth retrying.
 *
 * p3dx-aaa raises exactly two explicit failures — 400 MISSING_REFRESH_TOKEN and
 * 401 REFRESH_FAILED — and both mean the refresh token itself is unusable, so
 * retrying is pointless and the session is genuinely over. Everything else
 * (Keycloak unreachable, a 5xx from the token endpoint, the generic error
 * middleware, a dropped connection) is transient: the refresh token is probably
 * still valid, so logging the user out would discard a recoverable session.
 */
export function isTerminalRefreshFailure(err: unknown): boolean {
	if (err instanceof RefreshProtocolError) return true;
	const status = (err as { response?: { status?: number } } | null)?.response?.status;
	return status === 400 || status === 401;
}

export async function refreshAccessToken(refreshToken: string): Promise<RenewedTokens> {
	const base = auth_backend_url.replace(/\/+$/, "");
	const res = await axios.post(
		`${base}/p3dx/sso/refresh`,
		{ refresh_token: refreshToken },
		{ headers: { "content-type": "application/json" } }
	);

	const body = (res.data ?? {}) as Record<string, unknown>;
	// The refresh route only ever emits `access_token`; the other spellings are a
	// harmless superset kept because the callback fragment uses auth_access_token.
	const access =
		body.access_token ?? body.auth_access_token ?? body.accessToken;
	if (typeof access !== "string" || !access) {
		throw new RefreshProtocolError("Refresh response carried no access token.");
	}

	const refresh = body.refresh_token ?? body.refreshToken;
	return {
		access_token: access,
		refresh_token: typeof refresh === "string" && refresh ? refresh : undefined,
	};
}

import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch } from "@/store/store";
import {
	selectAccessToken,
	setToken,
	setUnauthenticated,
} from "@/store/auth/authSlice";
import {
	clearStoredRefreshToken,
	clearStoredToken,
	decodeJwtPayload,
	getStoredRefreshToken,
	setStoredRefreshToken,
	setStoredToken,
} from "@/utils/authStorage";
import {
	RENEW_LEAD_MS,
	TRANSIENT_BACKOFF_MS,
	isTerminalRefreshFailure,
	refreshAccessToken,
} from "@/utils/authRefresh";

/**
 * Keep the access token alive for as long as the refresh token allows.
 *
 * The effect re-runs whenever the token changes, so each successful renewal
 * schedules the next one — no polling, one timer at a time. Renewal reads `exp`
 * from the token itself rather than trusting the `expires_in` we were handed,
 * so a stored token resumed from a previous session is scheduled correctly.
 */
export function useTokenRenewal(): void {
	const dispatch = useDispatch<AppDispatch>();
	const accessToken = useSelector(selectAccessToken);

	useEffect(() => {
		if (!accessToken) return;

		const refreshToken = getStoredRefreshToken();
		// No refresh token means the SSO route was not used (e.g. a token pasted
		// by hand in local dev). Nothing to renew with — leave it alone rather
		// than tearing down a session the developer deliberately supplied.
		if (!refreshToken) return;

		const payload = decodeJwtPayload(accessToken);
		if (typeof payload?.exp !== "number") return;

		let cancelled = false;
		let attempt = 0;
		let timer: ReturnType<typeof setTimeout>;

		const endSession = () => {
			clearStoredToken();
			clearStoredRefreshToken();
			dispatch(setUnauthenticated());
		};

		const attemptRenewal = async () => {
			try {
				// Re-read the stored token: a previous attempt may have rotated it.
				const current = getStoredRefreshToken() ?? refreshToken;
				const next = await refreshAccessToken(current);
				if (cancelled) return;
				setStoredToken(next.access_token);
				if (next.refresh_token) setStoredRefreshToken(next.refresh_token);
				// Updating the token re-runs this effect, scheduling the next renewal.
				dispatch(setToken(next.access_token));
			} catch (err) {
				if (cancelled) return;
				if (isTerminalRefreshFailure(err)) {
					endSession();
					return;
				}
				// Transient. Keep the session and retry — a brief outage in the auth
				// service should not log out a user whose refresh token is still good.
				if (attempt >= TRANSIENT_BACKOFF_MS.length) {
					endSession();
					return;
				}
				timer = setTimeout(attemptRenewal, TRANSIENT_BACKOFF_MS[attempt++]);
			}
		};

		const delay = Math.max(payload.exp * 1000 - Date.now() - RENEW_LEAD_MS, 0);
		timer = setTimeout(attemptRenewal, delay);

		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [accessToken, dispatch]);
}

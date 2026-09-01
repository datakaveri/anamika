import { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { AppDispatch } from "@/store/store";
import { setToken, setUnauthenticated, setDevMockAuth } from "@/store/auth/authSlice";
import { parseHashFragment } from "@/utils/authHashParser";
import {
	getStoredToken,
	setStoredToken,
	clearStoredToken,
	setStoredRefreshToken,
	clearStoredRefreshToken,
	isTokenExpired,
	isLikelyJwt,
	isSignedOut,
	clearSignedOut,
} from "@/utils/authStorage";
import { useTokenRenewal } from "./useTokenRenewal";
import { sso_login_url, AUTH_MOCK, DEV_ACCESS_TOKEN } from "@/environments/environments";
import { ReactNode } from "react";

interface AuthBootstrapProps {
	children: ReactNode;
}

export default function AuthBootstrap({ children }: AuthBootstrapProps) {
	const dispatch = useDispatch<AppDispatch>();
	const [ready, setReady] = useState(false);

	// Keeps the session alive once a token exists; a no-op until one does.
	useTokenRenewal();

	useEffect(() => {
		const hash = parseHashFragment();

		if (hash) {
			// Validate before adopting. Previously anything here was accepted, so
			// `#access_token=1` produced a session that looked authenticated (Launch
			// enabled, token stored) but 401'd on every API call — the failure
			// surfaced far from its cause. Real SSO always returns a JWT, so anything
			// else is a mistake worth reporting loudly.
			if (!isLikelyJwt(hash.access_token)) {
				console.error(
					"[auth] Ignoring #access_token — it is not a JWT (expected three " +
						"dot-separated parts). Paste the full auth_access_token from the " +
						"deployed app. A placeholder here logs you in but every request will " +
						"fail with 401."
				);
				clearStoredToken();
				window.history.replaceState(null, "", window.location.pathname + window.location.search);
				dispatch(setUnauthenticated());
				setReady(true);
				return;
			}
			if (isTokenExpired(hash.access_token)) {
				console.error("[auth] Ignoring #access_token — it has already expired.");
				clearStoredToken();
				window.history.replaceState(null, "", window.location.pathname + window.location.search);
				dispatch(setUnauthenticated());
				setReady(true);
				return;
			}
			// A token in the fragment means SSO just completed, so whatever the
			// previous logout recorded no longer applies.
			clearSignedOut();
			dispatch(setToken(hash.access_token));
			setStoredToken(hash.access_token);
			// The SSO callback has always sent this alongside the access token; it
			// was simply never stored, which is why sessions died after ~5 minutes.
			if (hash.refresh_token) setStoredRefreshToken(hash.refresh_token);
			window.history.replaceState(null, "", window.location.pathname + window.location.search);
			setReady(true);
			return;
		}

		// A deliberate logout outranks every automatic way back in, so this is
		// checked ahead of all of them — the dev token, the stored token, the
		// localhost bypass and the SSO redirect. On a deployed host the redirect
		// alone would defeat logout: the Keycloak session at platform.iudx.io
		// outlives our token, so the round trip would return a fresh one within a
		// second. Clearing storage as well keeps getUsableToken() — which reads
		// localStorage at call time — from authorising requests the UI believes
		// are signed out. Cleared by the Login button and by a token from SSO.
		if (isSignedOut()) {
			clearStoredToken();
			clearStoredRefreshToken();
			dispatch(setUnauthenticated());
			setReady(true);
			return;
		}

		// An explicitly configured dev token wins over whatever is in localStorage.
		// Checked BEFORE the stored token on purpose: a stale placeholder there
		// (a bare "1", say) would otherwise be adopted as the session and this
		// branch would never run, making VITE_DEV_ACCESS_TOKEN silently do nothing
		// while every request came back 401.
		if (DEV_ACCESS_TOKEN) {
			if (isTokenExpired(DEV_ACCESS_TOKEN)) {
				console.warn(
					"[dev] VITE_DEV_ACCESS_TOKEN has expired. Copy a fresh token from the " +
						"deployed app (DevTools > Application > Local Storage > auth_access_token) " +
						"into .env.local and restart the dev server."
				);
			} else if (!isLikelyJwt(DEV_ACCESS_TOKEN)) {
				console.warn(
					"[dev] VITE_DEV_ACCESS_TOKEN is not a JWT (expected three dot-separated " +
						"parts). Copy the whole value of auth_access_token from the deployed app."
				);
			} else {
				dispatch(setToken(DEV_ACCESS_TOKEN));
				setStoredToken(DEV_ACCESS_TOKEN);
				console.info("[dev] Using VITE_DEV_ACCESS_TOKEN. Not present in production builds.");
				setReady(true);
				return;
			}
		}

		const stored = getStoredToken();
		// isLikelyJwt as well as the expiry check: isTokenExpired answers "has this
		// expired?", and for a value it cannot parse the honest answer is "no" — so
		// on its own it lets junk through as a valid session.
		if (stored && isLikelyJwt(stored) && !isTokenExpired(stored)) {
			dispatch(setToken(stored));
			setReady(true);
			return;
		}
		if (stored && !isLikelyJwt(stored)) {
			console.warn(
				"[auth] Discarding a stored access token that is not a JWT. " +
					"Sign in again to get a valid one."
			);
		}

		// Missing or expired token. Clear the refresh token as well: renewal is
		// driven from a live access token, so a stale pair left behind would only
		// be picked up after a fresh login replaced it anyway.
		clearStoredToken();
		clearStoredRefreshToken();

		// Local dev: the SSO callback redirect_uri points at the deployed app, not
		// localhost, so bouncing to SSO would never return a token here. Skip the
		// redirect and let the app load unauthenticated so it can be tested locally.
		const isLocalhost =
			window.location.hostname === "localhost" ||
			window.location.hostname === "127.0.0.1";
		if (isLocalhost) {
			if (import.meta.env.DEV && !DEV_ACCESS_TOKEN) {
				console.warn(
					"[dev] No session on localhost. Authenticated calls will return 401 " +
						'"Authentication required". Set VITE_DEV_ACCESS_TOKEN in .env.local to a ' +
						"token copied from the deployed app, then restart the dev server."
				);
			}
			// AUTH_MOCK remains localhost-only; it is useful for UI work without a
			// live backend when no development token has been supplied.
			dispatch(AUTH_MOCK ? setDevMockAuth() : setUnauthenticated());
			setReady(true);
			return;
		}

		// Deployed: send the user to SSO. Stay unready (render nothing) while the
		// browser navigates away.
		window.location.assign(sso_login_url);
	}, [dispatch]);

	if (!ready) {
		return null;
	}

	return <>{children}</>;
}

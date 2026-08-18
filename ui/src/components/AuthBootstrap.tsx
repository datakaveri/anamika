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
} from "@/utils/authStorage";
import { useTokenRenewal } from "./useTokenRenewal";
import { sso_login_url, AUTH_MOCK } from "@/environments/environments";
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
			dispatch(setToken(hash.access_token));
			setStoredToken(hash.access_token);
			// The SSO callback has always sent this alongside the access token; it
			// was simply never stored, which is why sessions died after ~5 minutes.
			if (hash.refresh_token) setStoredRefreshToken(hash.refresh_token);
			window.history.replaceState(null, "", window.location.pathname + window.location.search);
			setReady(true);
			return;
		}

		const stored = getStoredToken();
		if (stored && !isTokenExpired(stored)) {
			dispatch(setToken(stored));
			setReady(true);
			return;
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
			// AUTH_MOCK is checked INSIDE the localhost branch, never outside it, so
			// setting the env var in a real environment still cannot flip a deployed
			// build into a logged-in state.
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

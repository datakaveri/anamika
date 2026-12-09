const KEY_ACCESS_TOKEN = "auth_access_token";
const KEY_REFRESH_TOKEN = "auth_refresh_token";
const KEY_SIGNED_OUT = "auth_signed_out";

export function getStoredToken(): string | null {
	return localStorage.getItem(KEY_ACCESS_TOKEN);
}

export function setStoredToken(token: string): void {
	localStorage.setItem(KEY_ACCESS_TOKEN, token);
}

export function clearStoredToken(): void {
	localStorage.removeItem(KEY_ACCESS_TOKEN);
}

export function getStoredRefreshToken(): string | null {
	return localStorage.getItem(KEY_REFRESH_TOKEN);
}

/** Keycloak rotates the refresh token on every renewal, so always re-store it. */
export function setStoredRefreshToken(token: string): void {
	localStorage.setItem(KEY_REFRESH_TOKEN, token);
}

export function clearStoredRefreshToken(): void {
	localStorage.removeItem(KEY_REFRESH_TOKEN);
}

/**
 * "The user asked to be signed out", remembered across reloads.
 *
 * Clearing the token is not enough on a deployed host: AuthBootstrap redirects
 * to SSO whenever it finds no token, and the Keycloak session cookie at
 * platform.iudx.io outlives our token — so the round trip would come straight
 * back with a fresh one and logout would look like it did nothing. This flag
 * tells AuthBootstrap the absence of a token is deliberate, so it renders the
 * logged-out app instead of bouncing.
 *
 * Sticky on purpose (localStorage, not sessionStorage): a logout should survive
 * a reload and a new tab. Clicking Login clears it, which is the only way back
 * in — see clearSignedOut().
 */
export function setSignedOut(): void {
	localStorage.setItem(KEY_SIGNED_OUT, "1");
}

export function clearSignedOut(): void {
	localStorage.removeItem(KEY_SIGNED_OUT);
}

export function isSignedOut(): boolean {
	return localStorage.getItem(KEY_SIGNED_OUT) === "1";
}

/**
 * JWTs are base64URL, which uses `-` and `_` where standard base64 uses `+` and
 * `/`, and drops padding. atob() understands only standard base64 and throws
 * InvalidCharacterError on the others — and roughly 1 in 32 characters of real
 * token data hits one, so a plain atob() fails on most genuine tokens.
 */
function base64UrlToBase64(value: string): string {
	const padded = value.replace(/-/g, "+").replace(/_/g, "/");
	return padded + "=".repeat((4 - (padded.length % 4)) % 4);
}

export function decodeJwtPayload(token: string): Record<string, any> | null {
	try {
		const parts = token.split(".");
		if (parts.length !== 3) return null;
		const payload = JSON.parse(atob(base64UrlToBase64(parts[1])));
		return payload && typeof payload === "object" ? payload : null;
	} catch {
		return null;
	}
}

/**
 * Structurally a JWT whose payload decodes.
 *
 * Needed because isTokenExpired() is deliberately lenient — it answers "has this
 * expired?", and for anything it cannot parse the honest answer is "no". That
 * makes a junk value like "1" look usable, so callers deciding whether to USE a
 * stored token must check this too. A stray placeholder in localStorage would
 * otherwise be adopted as the session token and every API call would 401.
 */
export function isLikelyJwt(token: string | null | undefined): boolean {
	return Boolean(token) && decodeJwtPayload(token as string) !== null;
}

/**
 * True only when the token is a JWT with an `exp` claim that has passed.
 * A missing/unparseable `exp` returns false so we never trigger a redirect
 * loop on opaque tokens — absence of the token itself is handled separately.
 */
export function isTokenExpired(token: string): boolean {
	const payload = decodeJwtPayload(token);
	if (!payload || typeof payload.exp !== "number") return false;
	return Date.now() >= payload.exp * 1000;
}

/** Seconds until the token expires; null if it carries no usable `exp`. */
export function secondsUntilExpiry(token: string): number | null {
	const payload = decodeJwtPayload(token);
	if (!payload || typeof payload.exp !== "number") return null;
	return Math.round(payload.exp - Date.now() / 1000);
}

/**
 * The freshest usable token at the moment of the call.
 *
 * Redux holds whatever was read at bootstrap, but these tokens are short-lived
 * (the IUDX access token is 300 s), and a long operation can easily outlive the
 * one the page started with. Reading storage at call time means a token replaced
 * mid-session — by another tab completing SSO, or pasted in during testing —
 * takes effect immediately, instead of requiring a reload that would reset the
 * wizard to step 1.
 *
 * Prefers stored over the fallback only when the stored one is genuinely usable,
 * so a stale or malformed entry can never displace a good in-memory token.
 */
export function getUsableToken(fallback: string | null): string | null {
	const stored = getStoredToken();
	if (stored && isLikelyJwt(stored) && !isTokenExpired(stored)) {
		return stored;
	}
	return fallback;
}

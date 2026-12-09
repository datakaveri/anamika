export interface HashFragment {
	access_token: string;
	refresh_token?: string;
	/** Seconds, as issued by Keycloak. Advisory only — renewal reads `exp`. */
	expires_in?: number;
}

export function parseHashFragment(): HashFragment | null {
	const hash = window.location.hash;
	if (!hash || hash.length < 2) return null;

	const params = new URLSearchParams(hash.substring(1));
	const access_token =
		params.get("access_token") ?? params.get("auth_access_token");
	if (!access_token) return null;

	const refresh_token = params.get("refresh_token") ?? undefined;
	const rawExpiry = params.get("expires_in");
	const expires_in = rawExpiry && Number.isFinite(Number(rawExpiry))
		? Number(rawExpiry)
		: undefined;

	return {
		access_token,
		refresh_token: refresh_token || undefined,
		expires_in,
	};
}

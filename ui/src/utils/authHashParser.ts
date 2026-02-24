export interface HashFragment {
	access_token: string;
	refresh_token?: string;
}

export function parseHashFragment(): HashFragment | null {
	const hash = window.location.hash;
	if (!hash || hash.length < 2) return null;

	const params = new URLSearchParams(hash.substring(1));
	const access_token = params.get("access_token");
	if (!access_token) return null;

	const refresh_token = params.get("refresh_token") ?? undefined;

	return {
		access_token,
		refresh_token: refresh_token || undefined,
	};
}

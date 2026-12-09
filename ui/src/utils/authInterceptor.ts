import axios from "axios";
import { tee_url, DEV_ACCESS_TOKEN } from "@/environments/environments";
import { getStoredToken } from "./authStorage";

/**
 * Attaches the SSO access token to middleware calls.
 *
 * Every `/jobs/*` and `/fleet/*` route is owner-scoped and answers 401 without a
 * Bearer token, and they are reached from a dozen thunks — so this is one
 * interceptor rather than a header on each call site.
 *
 * DELIBERATELY NOT GLOBAL-BY-URL. The interceptor fires for every axios request
 * in the app, including ones that leave our infrastructure entirely: the MAA
 * JWKS fetch goes to sharedeus2.eus2.attest.azure.net and Mapbox tiles go to
 * mapbox.com. Attaching an IUDX bearer token to those would hand a user's
 * credential to third parties that have no business holding it, and an
 * Authorization header on a cross-origin GET also forces a CORS preflight that
 * those endpoints may simply reject. So the token goes out only when the request
 * is actually addressed to our middleware.
 *
 * Requests that already set Authorization are left alone — the worker and
 * sendJwtsToAuthBackend pass their own, and the auth backend is a different
 * origin with a different audience.
 */
function isMiddlewareRequest(url: string | undefined, baseURL: string | undefined): boolean {
	if (!url) return false;
	let resolved: string;
	try {
		// Relative URLs (the /suggest-config dev proxy) resolve against our own
		// origin and are proxied to the middleware, so they count.
		resolved = new URL(url, baseURL || window.location.origin).toString();
	} catch {
		return false;
	}

	if (resolved.startsWith(tee_url.url)) return true;

	// Same-origin relative path: the dev proxy forwards it to the middleware.
	return resolved.startsWith(window.location.origin);
}

let installed = false;

export function installAuthInterceptor(): void {
	// StrictMode double-invokes effects and HMR re-imports modules; registering
	// twice would stack two identical interceptors on the same axios instance.
	if (installed) return;
	installed = true;

	axios.interceptors.request.use((config) => {
		if (config.headers?.Authorization) return config;
		if (!isMiddlewareRequest(config.url, config.baseURL)) return config;

		const token = getStoredToken() || DEV_ACCESS_TOKEN;
		if (token) {
			config.headers.Authorization = `Bearer ${token}`;
		}
		return config;
	});
}

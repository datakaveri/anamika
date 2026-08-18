// Two different hosts drive login: the Navbar button uses auth_ui_url, while
// AuthBootstrap's automatic redirect uses sso_login_url. Both are overridable
// from .env.local so a new platform host (or a different callback parameter
// name) can be tried locally without editing this tracked file.
export const auth_ui_url =
	import.meta.env.VITE_AUTH_UI_URL || "https://login.p3dx.iudx.org.in/";
export const auth_backend_url = "https://auth.p3dx.iudx.org.in/";
export const sso_login_url =
	import.meta.env.VITE_SSO_LOGIN_URL ||
	"https://auth.p3dx.iudx.org.in/p3dx/sso/login";

export const MAPBOX_API_KEY =
	"pk.eyJ1IjoiYW1hcnRoeWEwMyIsImEiOiJjbDF1ZWF1ZjYxamZ3M2JwdHRndnNtdnF3In0.oy5Fk8n13L9YO1B1aikI3g";
export const MAPBOX_STYLE = "mapbox://styles/mapbox/dark-v9";

export const auth_enclave_url =
	"https://authenclave.iudx.io/diffpriv_resource_server";
export const auth_enclave_auth =
	"Basic cHJvdmlkZXI6RXBpcGhhbnlEaW1seURvb3J3YXlFY29ub21pYw==";

export const create_job_env = {
	url: "https://authenclave.iudx.io/provider/view_create_job/",
};

export const inference_visualizer = {
	url: "https://dp.ppdx.iudx.org.in/inference_visualizer",
};

export const tee_url={
	url:"https://flowgate.iudx.org.in",
}

// Set to false once the privacy analysis service is stable
export const PRIVACY_MOCK = false;

/**
 * Local-dev only: treat the session as logged in when there is no SSO token.
 *
 * The SSO access token lives ~5 minutes and the callback redirect_uri points at
 * the deployed app, so local work otherwise means re-pasting a token into the
 * URL every few minutes just to get past the disabled buttons on the home page.
 *
 * Deliberately NOT a source constant: it reads an env var so nobody can commit
 * it as `true`, and .env.local is already covered by the `*.local` ignore rule.
 * AuthBootstrap additionally refuses to honour it off localhost, so this cannot
 * weaken a deployed build even if the variable is set in a real environment.
 *
 * Enable with `VITE_AUTH_MOCK=true` in .env.local, then restart `bun dev`.
 */
export const AUTH_MOCK = import.meta.env.VITE_AUTH_MOCK === "true";

export const issuer = {
	url: "https://sharedeus2.eus2.attest.azure.net"
}
// One entry point for login, shared by the Navbar button and AuthBootstrap's
// automatic redirect: the p3dx-aaa SSO route, which 302s to the IUDX platform
// (platform.iudx.io Keycloak) and hands the token back to this app in the
// callback fragment. The login.p3dx chooser UI is deliberately not used — it
// was a second, divergent way in.
//
// The route mints its own callback URL and PKCE state, so it ignores a
// redirect_uri appended by the caller: where the browser lands after a
// successful login is configured on the auth backend, not here. Override the
// whole URL with VITE_SSO_LOGIN_URL in .env.local to point at another host
// without editing this tracked file.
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

// Middleware base URL — BufferMiddleware-CVM, the middleware's own SEV-SNP
// confidential VM. gunicorn binds 0.0.0.0:4000, so addressing it by IP means
// port 4000 over plain http; there is no TLS terminator in front of a bare IP.
//
// The previous host (20.207.206.172) was the non-confidential middleware and is
// stopped — its scheduler competed with this one for the same enclave fleet.
//
// Override with VITE_TEE_URL in .env.local to point at a local mock.
export const tee_url={
	url: import.meta.env.VITE_TEE_URL || "http://4.240.9.35:4000",
}

/**
 * Local-development attestation stub.
 *
 * The TEE public key normally comes from a real MAA attestation token, which
 * requires a deployed enclave — so nothing that encrypts to that key can be
 * exercised on a laptop. With VITE_DEV_ATTESTATION=1 the app instead pulls
 * synthetic claims (in the real MAA shape) from the mock enclave, so the
 * production key-extraction path still runs for real; only the attestation
 * itself is stubbed.
 *
 * Gated on import.meta.env.DEV, which Vite replaces with `false` in production
 * builds — so this and everything it guards is dead-code-eliminated from `bun
 * run build` output. It cannot be switched on in a deployed bundle.
 */
export const DEV_ATTESTATION =
	import.meta.env.DEV && import.meta.env.VITE_DEV_ATTESTATION === "1";

/**
 * Local-development access token.
 *
 * AuthBootstrap deliberately skips the SSO redirect on localhost (the callback
 * redirect_uri points at the deployed app, so the round trip could never return
 * here). That is fine for UI work, but it leaves the app with no bearer token —
 * so every authenticated call to the real middleware comes back
 * 401 "Authentication required".
 *
 * Set VITE_DEV_ACCESS_TOKEN in .env.local to a token copied from the deployed
 * app to test against live backends from localhost.
 *
 * Gated on import.meta.env.DEV, which Vite replaces with `false` in production
 * builds, so this and everything it guards is dead-code-eliminated. A token can
 * never be baked into a deployed bundle through this path.
 */
export const DEV_ACCESS_TOKEN: string | null = import.meta.env.DEV
	? (import.meta.env.VITE_DEV_ACCESS_TOKEN as string) || null
	: null;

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

/**
 * Privacy Assistant feature flag.
 *
 * Keep this off by default so the assistant UI stays hidden while the rest of
 * the K-anonymization flow remains usable. Flip it on with
 * VITE_PRIVACY_ASSISTANT_ENABLED=true in .env.local when you want the assistant
 * back.
 */
export const PRIVACY_ASSISTANT_ENABLED =
	import.meta.env.VITE_PRIVACY_ASSISTANT_ENABLED === "true";
const MB = 1024 * 1024;

// Direct upload: the whole dataset is chunked and encrypted in the browser, then
// streamed to the enclave — Azure Blob is not involved on the input side.
//
// chunkSize drives peak browser memory: crypto.subtle.encrypt is one-shot and
// allocates a fresh output buffer, so plaintext + ciphertext are both live at the
// moment it returns. Peak is therefore 2 x chunkSize, and concurrency MUST stay 1.
// See docs/direct-dataset-upload-plan.md sections 3.2/3.3.
export const direct_upload = {
	/**
	 * Plaintext bytes per chunk. Each PUT carries this plus a 16-byte GCM tag, so
	 * it must sit under nginx's `client_max_body_size` on the upload route — a
	 * larger value is rejected with a 413 before the request reaches the app.
	 *
	 * Override with VITE_DIRECT_CHUNK_SIZE (bytes) to fit a smaller server limit.
	 * Note the enclave caps an upload at maxChunks, so a smaller chunk also lowers
	 * the largest file that can be sent: max file = chunkSize * maxChunks.
	 */
	chunkSize: Number(import.meta.env.VITE_DIRECT_CHUNK_SIZE) || 64 * MB,
	memoryBudgetBytes: 128 * MB,
	maxChunks: 16,
	/** Do not raise. This is the memory bound, not a performance knob. */
	concurrency: 1,
	retries: 3,
	chunkTimeoutMs: 300_000,
	/** Enforced in the UI, and again by middleware and enclave. */
	maxBytesByFormat: {
		csv: 100 * MB,
		json: 100 * MB,
		excel: 25 * MB,
		dicom: 100 * MB,
	} as Record<string, number>,
	/** Bytes of the head slice parsed for preview. Never parse the whole file. */
	previewBytes: 1 * MB,
	/** Resume records older than this are discarded client-side. */
	sessionTtlMs: 30 * 60 * 1000,
} as const;

export const issuer = {
	url: "https://sharedeus2.eus2.attest.azure.net"
}

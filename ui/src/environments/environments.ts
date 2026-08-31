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

// Middleware base URL. The manager binds gunicorn on 0.0.0.0:4000 (see
// enclavemanager.service), so addressing the host by IP means port 4000 over
// plain http — there is no nginx/TLS terminator in front of a bare IP.
//
// Override with VITE_TEE_URL in .env.local to point the app at the local mock
// enclave (tools/mock_enclave.py) or back at a named host such as
// https://flowgate.iudx.org.in.
export const tee_url={
	url: import.meta.env.VITE_TEE_URL || "http://20.207.206.172:4000",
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
 * Local-development escape hatch for attestation POLICY validation.
 *
 * The signature check always runs. This skips only the second half — comparing
 * the launch measurement and PCRs against the expected values from
 * `/enclave/referencevalues` — which is currently unusable because the
 * middleware's managed identity gets a 403 from Key Vault reading
 * `pcr-reference`, so the endpoint answers 502 and every token fails.
 *
 * Gated on import.meta.env.DEV, which Vite replaces with `false` in production
 * builds, so this and everything it guards is dead-code-eliminated from `bun run
 * build`. That is the entire reason it is a flag and not a commented-out line:
 * a comment disables the check everywhere, including production, and looks
 * identical to code that works. This cannot weaken a deployed bundle.
 *
 * Turning it on means the app will encrypt to an enclave without checking WHAT
 * CODE is running inside it. Fine against a fleet you control on a laptop;
 * never a substitute for fixing the Key Vault grant.
 *
 * Enable with VITE_SKIP_ATTESTATION_POLICY=1 in .env.local.
 */
export const SKIP_ATTESTATION_POLICY =
	import.meta.env.DEV && import.meta.env.VITE_SKIP_ATTESTATION_POLICY === "1";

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

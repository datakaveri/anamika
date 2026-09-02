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
// confidential VM, behind Caddy terminating TLS on the VM itself.
//
// It MUST be https. This app is served over https from spider.p3dx.iudx.org.in,
// and a page loaded over https cannot call a plain http address at all —
// browsers block active mixed content outright, with no warning the user can
// dismiss. The previous value here (http://4.240.9.35:4000) therefore could not
// work from the deployed site; it worked only from `npm run dev` on
// http://localhost:5173, which is itself http.
//
// The previous host (20.207.206.172) was the non-confidential middleware and is
// stopped — its scheduler competed with this one for the same enclave fleet.
//
// Override with VITE_TEE_URL in .env.local to point at a local mock. The
// default is the real deployment rather than an env var someone has to remember
// at build time: a build that forgets it should still be correct.
export const tee_url={
	url: import.meta.env.VITE_TEE_URL || "https://buffer-middleware.iudx.org.in",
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
	/**
	 * Enforced in the UI, and again by middleware and enclave. Raising a value
	 * here alone only moves the point at which the SERVER rejects the upload —
	 * the middleware's /upload/init check and the enclave's own cap have to move
	 * with it, or the user picks a file and gets a 413 several steps later.
	 *
	 * 300 MB costs the browser nothing: peak memory is 2 x chunkSize regardless
	 * of file size, and 300 MB is 5 chunks against a 16-chunk ceiling. The cost
	 * lands in the enclave, where scratch is tmpfs (i.e. RAM out of ~8 GiB) and
	 * pandas holds a CSV at roughly 8-10x its on-disk size — so a 300 MB CSV
	 * wants ~3 GB of headroom, and enclave scratch sizing has to grow to match.
	 * See docs/direct-upload-all-formats.md.
	 *
	 * Excel and image stay far lower, and for a different reason entirely: an
	 * .xlsx is a zip container with no useful head slice, so the browser parses
	 * the WHOLE file to preview it, and an image is decoded and rendered in full
	 * by ImagePreview. Those two are bounded by browser memory at preview time,
	 * which no amount of enclave headroom changes.
	 */
	maxBytesByFormat: {
		csv: 300 * MB,
		json: 300 * MB,
		excel: 25 * MB,
		dicom: 300 * MB,
		image: 25 * MB,
	} as Record<string, number>,
	/** Bytes of the head slice parsed for preview. Never parse the whole file. */
	previewBytes: 1 * MB,
	/** Resume records older than this are discarded client-side. */
	sessionTtlMs: 30 * 60 * 1000,
} as const;

/**
 * Privacy Assistant scan sample.
 *
 * /privacy/scan takes the dataset as a multipart body and the enclave rejects
 * anything over 40 MB, so a 100 MB dataset has to be cut down in the browser
 * before it is sent. The cut is a head slice, not a full parse - see
 * utils/headPreview.ts for why the whole file is never materialised.
 *
 * Both caps apply and whichever binds first wins. maxRows is the one that
 * usually binds (20k rows of a typical 20-column CSV is ~6 MB) and it exists
 * because the agent stops getting more accurate long before the byte budget
 * runs out. What it needs rows for is DISTINCT VALUES: the categorical
 * hierarchy lattice, the derived-column relationships and the quasi-identifier
 * cardinality estimates all come from the values, not the column names. That
 * is also why the sample is not cut to a handful of rows - a two-row sample
 * reduces the agent to guessing from headers and makes `coverage: "complete"`
 * on a hierarchy impossible to establish.
 *
 * maxBytes is the hard one: exceed it and the request comes back 413. It sits
 * under the enclave's 40 MB rather than on it, to leave room for multipart
 * framing and in case the limit is enforced on the encoded body.
 */
export const privacy_scan = {
	/** Hard ceiling on the multipart body. Must stay under the enclave's 40 MB. */
	maxBytes: Number(import.meta.env.VITE_PRIVACY_SCAN_MAX_BYTES) || 32 * MB,
	/** Advisory: enforced by estimate, since an exact count needs a full parse. */
	maxRows: Number(import.meta.env.VITE_PRIVACY_SCAN_MAX_ROWS) || 20_000,
	/** Head slice read to estimate bytes-per-row before choosing the real slice. */
	probeBytes: 256 * 1024,
} as const;

export const issuer = {
	url: "https://sharedeus2.eus2.attest.azure.net"
}

/**
 * Where "Report an issue" sends.
 *
 * There is no feedback endpoint on the middleware, so a report is composed
 * client-side and handed to the user's own mail client — which also means the
 * user sees exactly what they are sending before it leaves, rather than the app
 * posting their session details somewhere on their behalf.
 *
 * Override with VITE_ISSUE_REPORT_EMAIL in .env.local, or change it here when
 * the destination becomes a shared inbox or a ticket queue.
 */
export const issue_report = {
	/** Where a report is addressed. Also the mailto: fallback's recipient. */
	email: import.meta.env.VITE_ISSUE_REPORT_EMAIL || "kailash.reddy@datakaveri.org",

	/**
	 * Endpoint that sends the report, so the user never leaves the page.
	 *
	 * A browser cannot send mail on its own — something server-side has to. This
	 * points at our own middleware by default rather than a third-party form
	 * service, and that is a deliberate call for this product: a report carries a
	 * job id and the reporter's identity, and routing those through an outside
	 * relay would put SPIDEr's own telemetry somewhere SPIDEr does not control.
	 * The middleware already holds far more sensitive material and already
	 * authenticates every call, so it costs nothing to add.
	 *
	 * `/feedback` DOES NOT EXIST YET — see docs/feedback-endpoint.md for the ~30
	 * lines it needs. Until it does, ReportIssueDialog falls back to the mail
	 * client automatically, so the button works either way and starts sending
	 * directly the moment the route is deployed.
	 *
	 * Point VITE_ISSUE_REPORT_URL at something else (a serverless function, a
	 * form relay) to change the destination without a code change. Anything off
	 * tee_url gets no bearer token attached — see utils/authInterceptor.
	 */
	endpoint: import.meta.env.VITE_ISSUE_REPORT_URL || `${tee_url.url}/feedback`,

	/**
	 * mailto: is a URL, and Outlook/Gmail truncate long ones (~2000 chars is the
	 * safe ceiling across clients). Anything over this is left out of the
	 * pre-filled mail and the user is pointed at Copy report instead of quietly
	 * losing the half that mattered. Only applies to the fallback; a direct POST
	 * has no such limit.
	 */
	maxMailtoBodyChars: 1800,
} as const;

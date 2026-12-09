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

/**
 * Developer mode (Settings → Developer mode) unlocks pages that are not part of
 * the product yet, starting with Document OCR (/dev/ocr). The switch asks for a
 * password whose SHA-256 hex digest is VITE_DEV_MODE_PASSWORD_SHA256; with no
 * digest set, developer mode cannot be turned on.
 *
 * This only hides the page. Anything in the bundle, the digest included, is
 * readable by whoever loads the site, so it is not access control: the OCR
 * service has to check its own token before this goes on the deployed site.
 */
export const DEV_MODE_PASSWORD_SHA256 = (
	import.meta.env.VITE_DEV_MODE_PASSWORD_SHA256 || ""
).toLowerCase();

/**
 * Document OCR + PII masking service (OCRPipeline VM, ocr-redact-ui on :8090).
 * The service is plain http with no CORS headers, so a browser cannot call it
 * directly from an https page.
 *   - dev: "/ocr-api", the Vite dev-server proxy in vite.config.ts.
 *   - deployed: the middleware's Caddy route /ocr (added 2026-11-10), which
 *     forwards to the service over its own https listener, answers CORS for
 *     the Anamika origins and requires the X-OCR-Key header. The key is not in
 *     this bundle: the developer enters it in Settings (getOcrKey).
 * VITE_OCR_URL overrides both.
 */
export const OCR_URL = (
	import.meta.env.VITE_OCR_URL || (import.meta.env.DEV ? "/ocr-api" : `${tee_url.url}/ocr`)
).replace(/\/$/, "");

/** True when OCR calls go through the middleware, which needs the access key. */
export const OCR_NEEDS_KEY = !OCR_URL.startsWith("/");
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
	/**
	 * Most files a folder upload may hold. Not a transport limit — the tar is one
	 * upload whatever it contains, and total size is still bounded by maxChunks —
	 * but a guard against picking a home directory by mistake. The enclave runs
	 * the pipeline once per file, so it is also the number of runs one job makes.
	 */
	maxFolderFiles: 10_000,
	/**
	 * Most bytes a folder bundle may hold, by member format. The per-format caps
	 * above are per FILE (and Excel/image are about browser preview memory, which
	 * only the sample costs here); these are the enclave's budget for the whole
	 * tar, on tmpfs scratch (2 GiB of RAM).
	 *
	 * CSV / JSON / Excel are combined into one table and k-anonymised jointly;
	 * pandas holds that at ~8-10x its on-disk size, so 500 MB is ~4-5 GB of an
	 * 8 GiB enclave. Past that needs a bigger VM, not a constant.
	 * DICOM / image run per file. 1 GB relies on the enclave streaming its output
	 * container (no staged copy) with scratch grown to ~3 GiB, and it is also the
	 * transport ceiling: chunkSize x maxChunks = 64 MB x 16.
	 *
	 * The middleware enforces the same table at /upload/init (MAX_FOLDER_BYTES in
	 * routes/jobs.py, env UPLOAD_MAX_FOLDER_BYTES_<FORMAT>); raise all three
	 * together.
	 */
	maxFolderBytesByFormat: {
		csv: 500 * MB,
		json: 500 * MB,
		excel: 500 * MB,
		dicom: 1024 * MB,
		image: 1024 * MB,
	},
	/** Resume records older than this are discarded client-side. */
	sessionTtlMs: 30 * 60 * 1000,
} as const;

/**
 * Privacy Assistant scan sample.
 *
 * /privacy/scan takes the dataset as a multipart body. To keep the scan fast
 * and the upload small regardless of the source file's size, EVERY scan is
 * capped to whichever of maxRows / maxBytes binds first - a large dataset is
 * cut down for the enclave's 40 MB body limit, and a small one is still cut
 * down to maxRows so the round trip stays quick. The cut is a head slice, not
 * a full parse - see utils/headPreview.ts for why the whole file is never
 * materialised.
 *
 * This trades hierarchy/coverage accuracy for speed: a 10-row sample gives
 * the agent far fewer distinct values than a full column scan would, so
 * `coverage: "complete"` on a hierarchy is effectively unreachable. That is
 * the deliberate choice here - see withSampleNote in scanThunk.ts for the
 * user-facing caveat.
 */
export const privacy_scan = {
	/** Hard ceiling on the multipart body. Must stay under the enclave's 40 MB. */
	maxBytes: Number(import.meta.env.VITE_PRIVACY_SCAN_MAX_BYTES) || 2 * MB,
	/** Sample size cap, applied unconditionally - see comment above. */
	maxRows: Number(import.meta.env.VITE_PRIVACY_SCAN_MAX_ROWS) || 10,
	/** Head slice read to estimate bytes-per-row before choosing the real slice. */
	probeBytes: 256 * 1024,
} as const;

/**
 * Client-side ceilings for the Privacy Assistant's calls.
 *
 * Without them, a stopped LLM VM cost the user ~4.5 minutes of spinner: the
 * middleware's requests.post(timeout=180) also bounds the TCP connect, so it
 * waits ~2m15s for the primary VM's SYN to give up, then the same again for
 * the fallback, before answering 502 (journal, 2026-11-02: six scans, 268–272 s
 * each). Healthy calls measured over the same 40 days: scan ≤35 s, suggest
 * ≤1 s, chat ≤2 s. Each ceiling sits well past a healthy call and well before
 * the first ~135 s connect timeout, so hitting one means the VM is down and
 * the user is told so (apiError.PRIVACY_ASSISTANT_UNAVAILABLE).
 */
export const privacy_timeouts = {
	scanMs: Number(import.meta.env.VITE_PRIVACY_SCAN_TIMEOUT_MS) || 90_000,
	suggestMs: Number(import.meta.env.VITE_PRIVACY_SUGGEST_TIMEOUT_MS) || 60_000,
	chatMs: Number(import.meta.env.VITE_PRIVACY_CHAT_TIMEOUT_MS) || 60_000,
	hierarchyMs: Number(import.meta.env.VITE_PRIVACY_HIERARCHY_TIMEOUT_MS) || 120_000,
} as const;

/**
 * Nested JSON config suggestion (POST /privacy/suggest-config/nested).
 *
 * Not the scan above: there is no CSV conversion, because flattening is what
 * turned every nested object into "[object Object]". The JSON goes as JSON, and
 * the LLM service returns a finished SKALD `nested_json` config in one call.
 *
 * A file up to sampleBytes is sent whole, so the field inventory and its
 * distinct counts are exact. Past that, the first sampleRecords records of a
 * top-level array are sent instead — the service caps a request at 20 MB and
 * the model only reads per-field statistics anyway.
 */
export const nested_suggest = {
	sampleBytes: Number(import.meta.env.VITE_NESTED_SUGGEST_SAMPLE_BYTES) || 4 * MB,
	sampleRecords: Number(import.meta.env.VITE_NESTED_SUGGEST_SAMPLE_RECORDS) || 1000,
	/**
	 * The service refuses more leaf paths than this in one run (MAX_NESTED_PATHS
	 * on the LLM VM). Checked against the inventory so the user hears it before a
	 * multi-minute wait rather than after; the service still enforces its own.
	 */
	maxPaths: Number(import.meta.env.VITE_NESTED_SUGGEST_MAX_PATHS) || 40,
	/**
	 * Ceiling for the start request. A batched run answers 202 at once, but an
	 * LLM service that predates batching answers synchronously; the middleware
	 * waits 310 s for it, and this sits past that so its error arrives first.
	 */
	timeoutMs: 330_000,
	/**
	 * Display estimate only: ~12 s per 40-field batch on the LLM VM's A100
	 * (measured 2026-10-07: 88 fields in 3 batches took 33–38 s). If the GPU
	 * drops out, Ollama silently falls back to CPU and this becomes minutes.
	 */
	secondsPerBatch: 12,
	/**
	 * Where the enclave stages the decrypted input, relative to SKALD's root: the
	 * manager mounts it at /app/data. The service's own default
	 * (`data/<dataset>`) names a path that never exists there.
	 */
	inputPath: "data",
	/**
	 * Whether a nested config may be submitted as a job.
	 *
	 * ON since 2026-10-07 by decision, with a KNOWN OPEN LEAK: until the enclave
	 * manager handles nested_json output, it uploads the run's
	 * nested_json_salt.json and nested_json_token_vault.json to the consumer's
	 * container (making every pseudonym reversible), and misses the de-identified
	 * documents in output/<dataset>/. Fix: docs/nested-json-enclave-prompt.md.
	 * Set VITE_NESTED_SUBMIT_ENABLED=false to switch submission off again.
	 */
	submitEnabled: import.meta.env.VITE_NESTED_SUBMIT_ENABLED !== "false",
} as const;

export const issuer = {
	url: "https://sharedeus2.eus2.attest.azure.net"
}

/**
 * The MAA issuer the AO's own VM attests against. A shared MAA endpoint signs only for its own
 * region, so an AO outside East US 2 needs its regional issuer (e.g. the Central India dev AO:
 * https://sharedcin.cin.attest.azure.net). Pinned at build time (VITE_ANAMIKA_AO_MAA_ISSUER),
 * never taken from the token. Defaults to the fleet issuer.
 */
export const ANAMIKA_AO_MAA_ISSUER: string = (import.meta.env.VITE_ANAMIKA_AO_MAA_ISSUER || issuer.url).replace(/\/+$/, "");

/**
 * Where "Report an issue" sends.
 *
 * The middleware's feedback endpoint exists but has no mail transport yet, so a
 * report is still composed client-side and handed to the user's own mail client
 * — which also means the user sees exactly what they are sending before it
 * leaves, rather than the app posting their session details on their behalf.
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
	 * `/feedback` is deployed (routes/feedback.py on the middleware). It stores
	 * every report durably, but it answers 404 until a mail transport is
	 * configured there — FEEDBACK_TO plus FEEDBACK_SMTP_HOST — because a 202 with
	 * nowhere to deliver would tell the user "sent" while the report sat in a
	 * table nobody watches. So ReportIssueDialog still falls back to the mail
	 * client today, and starts posting directly the moment SMTP is set, with no
	 * change on either side. See docs/feedback-endpoint.md.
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

/**
 * FHIR Bundle free text cleaned by NER (skald-fta's FHIR mode).
 *
 * On since 2026-11-22: all five k-anon TEEs run P3DX-SE-manager ffb9a45 (the
 * FHIR swap) with skald-fta v1.3 pinned by digest. When the user releases FHIR
 * free text, the config carries free_text_anonymization {paths, columns}, and
 * skald-fta NER-cleans those fields inside the enclave before SKALD runs.
 * Set VITE_FHIR_NER_FREE_TEXT=false to fall back to releasing free text as it
 * arrived (SKALD's fhir_bundle free_text means "keep"), e.g. against an
 * enclave older than ffb9a45, which refuses or mishandles the block.
 */
export const fhir_free_text = {
	nerEnabled: import.meta.env.VITE_FHIR_NER_FREE_TEXT !== "false",
};

/**
 * DICOM + the shared NER engine (2026-11-23): the `free_text_anonymization`
 * tag action (redact names/IDs inside free-text tags, keep the rest) and
 * `dicom_deidentify.shared_ner.pixel_text` (the engine also checks burned-in
 * text). Needs skald-dicom 2.0.0-ner.1 or later in the enclave's compose file:
 * v2.0.0 REJECTS the action ("unsupported action"), failing the job. Off until
 * that image and the enclave code with the NER socket are rolled out; set
 * VITE_DICOM_SHARED_NER=true to build with it.
 */
export const dicom_shared_ner = {
	enabled: import.meta.env.VITE_DICOM_SHARED_NER === "true",
};

/**
 * Anamika confidential-compute path (keys-only design), see src/anamika/.
 *
 * Both are unset in a normal build, which hides the new path entirely: no
 * route, no menu entry, no toggle, and every application keeps using the
 * middleware flow exactly as before.
 *
 *   VITE_ANAMIKA_AO_URL   base URL of the Orchestrator (AO). Unset = path off.
 *   VITE_ANAMIKA_APPS     comma-separated applications that use the AO path
 *                         (kanon,dp,skald_dicom,skald_image,fhir_bundle,
 *                         nested_json,ocr). Unset/empty = none, so setting the
 *                         URL alone changes nothing about the existing flow.
 */
export const ANAMIKA_AO_URL: string = (import.meta.env.VITE_ANAMIKA_AO_URL || "").replace(/\/+$/, "");
/** The AO VM's Azure VM id (x-ms-azurevm-vmid). The browser accepts only that VM's attestation; see anamika/ao/aoPolicy.ts. */
export const ANAMIKA_AO_VM_ID: string = import.meta.env.VITE_ANAMIKA_AO_VM_ID || "";
/**
 * Free-text NER on the AO path. Off by default: until it works there (2026-12), a wizard run whose config
 * needs NER keeps today's middleware path, which runs it in the NER TEE. "true" sends it to the AO.
 */
export const ANAMIKA_NER: boolean = import.meta.env.VITE_ANAMIKA_NER === "true";
export const ANAMIKA_APPS: string[] = (import.meta.env.VITE_ANAMIKA_APPS || "")
	.split(",")
	.map((s: string) => s.trim())
	.filter(Boolean);

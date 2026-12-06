/**
 * Flow B: the data owner already packed the data (`anamika-bundle pack`) and left
 * it in their own Blob container. The browser sends only a job request naming
 * where it is and where K_user is. Nothing is encrypted or uploaded here.
 *
 * Pure checks and request building, so the rules the AO enforces (and the ones
 * whose failure would only show up inside a confidential VM) are caught in the form.
 */
import type { JobRequest } from "../ao/aoClient";
import { b64decode } from "../bundle/bundleCrypto";
import type { ApplicationId } from "../bundle/manifest";

/** Same pattern as job-request.schema.json `job_id`. */
export const JOB_ID_RE = /^[a-z0-9-]{6,64}$/;

export const jobIdProblem = (id: string): string | null =>
	JOB_ID_RE.test(id) ? null
		: "Use 6 to 64 characters: lowercase letters, digits and hyphens. It must be exactly the id you gave `anamika-bundle pack --job`, because every packed object is bound to it.";

/** A new id in the allowed alphabet, for an owner who has not packed yet. */
export const suggestJobId = (rand: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))) =>
	Array.from(rand(6), (b) => b.toString(16).padStart(2, "0")).join("");

export type KeyRefShape = "key" | "secret";

/**
 * https://{vault}/keys/{name}/{version}  -> released by Secure Key Release
 * https://{vault}/secrets/{name}[/{version}] -> plain secret read (base64 of 32 bytes)
 * The AO picks the mechanism from the URL shape, so the shape is all we can check.
 */
export function keyRefShape(ref: string): KeyRefShape | null {
	let u: URL;
	try { u = new URL(ref.trim()); } catch { return null; }
	if (u.protocol !== "https:" || u.search || u.hash) return null;
	const seg = u.pathname.split("/").filter(Boolean);
	if (seg[0] === "keys" && seg.length >= 2 && seg.length <= 3) return "key";
	if (seg[0] === "secrets" && seg.length >= 2 && seg.length <= 3) return "secret";
	return null;
}

export function keyRefProblem(ref: string): string | null {
	const shape = keyRefShape(ref);
	if (!shape) return "Give the Key Vault URL of the key (https://<vault>/keys/<name>/<version>) or of the secret (https://<vault>/secrets/<name>/<version>).";
	return null;
}

/** Advice, not an error: an unversioned secret URL can silently change which key the data was sealed under. */
export const keyRefWarning = (ref: string): string | null =>
	keyRefShape(ref) === "secret" && new URL(ref.trim()).pathname.split("/").filter(Boolean).length === 2
		? "This secret URL has no version. Add the version, so a later rotation cannot change which key the job reads."
		: null;

export const KEY_REF_EXPLAINER =
	"A key URL releases K_user only to the attested orchestrator (Secure Key Release, recommended for production). A secret URL stores K_user as a base64 secret that the orchestrator's managed identity can read: simpler, but anyone who can act as that identity can read it.";

export const blobUriProblem = (uri: string, what = "location"): string | null =>
	/^(abfss|https):\/\/[^\s/]+(\/\S*)?$/.test(uri.trim()) ? null
		: `The ${what} must start with abfss:// or https:// and name the account and container.`;

export interface FlowBForm {
	application: ApplicationId;
	dataType?: JobRequest["data_type"];
	jobId: string;
	uri: string;
	keyRef: string;
	credentialRef?: string;
	outputUri?: string;
	exploreK?: boolean;
	needsNer?: boolean;
}

/** First problem found, or null. The form shows it next to the field it is about. */
export function flowBProblems(f: FlowBForm): { field: keyof FlowBForm; message: string }[] {
	const out: { field: keyof FlowBForm; message: string }[] = [];
	const add = (field: keyof FlowBForm, message: string | null) => message && out.push({ field, message });
	add("jobId", jobIdProblem(f.jobId.trim()));
	add("uri", blobUriProblem(f.uri, "source location"));
	add("keyRef", keyRefProblem(f.keyRef));
	if (f.outputUri?.trim()) add("outputUri", blobUriProblem(f.outputUri, "output location"));
	return out;
}

export function buildFlowBRequest(f: FlowBForm): JobRequest {
	const r: JobRequest = {
		request_version: 1,
		application: f.application,
		job_id: f.jobId.trim(),
		source: {
			kind: "blob", uri: f.uri.trim(), key_ref: f.keyRef.trim(),
			// Absent, not empty: absent means "publicly readable, read anonymously".
			...(f.credentialRef?.trim() ? { credential_ref: f.credentialRef.trim() } : {}),
		},
		needs_ner: !!f.needsNer,
		explore_k: !!f.exploreK,
	};
	if (f.dataType) r.data_type = f.dataType;
	if (f.outputUri?.trim()) r.output = { uri: f.outputUri.trim() };
	return r;
}

/**
 * K_user from the owner's key file, read here and never sent anywhere. Same
 * accepted forms as `anamika-bundle`: 32 raw bytes, or their base64 (optionally
 * with a trailing newline).
 */
export function parseKeyFile(bytes: Uint8Array): Uint8Array {
	if (bytes.length === 32) return bytes.slice();
	let text = "";
	try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim(); } catch { /* binary of the wrong length */ }
	if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(text)) {
		try {
			const k = b64decode(text.replace(/-/g, "+").replace(/_/g, "/"));
			if (k.length === 32) return k;
		} catch { /* fall through */ }
	}
	throw new Error("This is not a K_user key file: expected 32 bytes, raw or base64.");
}

/**
 * Client for every route in contracts/openapi/ao.yaml.
 *
 * Key-sending routes (POST /jobs/{id}/key, POST /keys) go through attest():
 * fetch /attestation with a fresh nonce, verify the token, and only then wrap.
 * If anything fails nothing is sent. The browser never receives saved key
 * material back: GET /keys returns metadata only.
 */
import { generateKeyBytes, wrapKey, wrapLabel } from "../bundle/bundleCrypto";
import type { ApplicationId, KeyKind } from "../bundle/manifest";
import { newNonce, verifyAoAttestation, defaultMaaVerifier, type AoAttestation, type MaaVerifier, type VerifiedAo } from "./attestation";

export type JobState = "CREATED" | "KEY_STORED" | "PLANNING" | "RUNNING" | "AWAITING_APPROVAL" | "SUCCEEDED" | "FAILED" | "CANCELLED";

export interface Job {
	job_id: string; application: string; state: JobState; phase?: string | null;
	engine?: "spark" | "ray" | "local" | null; confidential: boolean;
	created_at: string; updated_at?: string; error_code?: string | null;
}
export interface JobRequest {
	request_version: 1;
	application: ApplicationId;
	data_type?: "csv" | "xlsx" | "json" | "ndjson" | "dicom" | "image" | "pdf" | "docx" | "fhir";
	source:
		| { kind: "upload"; byte_size: number; part_count: number; row_count?: number }
		/** Flow B: the owner's data is already packed in their Blob; `key_ref` is a Key Vault secret or key URL. */
		| { kind: "blob"; uri: string; key_ref: string; credential_ref?: string };
	/** Flow B only: the id the owner packed under (it is in every object's AAD). Refused on flow A. */
	job_id?: string;
	/** Flow B only. Absent: the output stays under staging/{job}/apply/ and is downloadable here. */
	output?: { uri: string };
	keys?: { slot: string; key_id: string }[];
	vault_writes?: string[];
	/** Vaults the job only reads (manifest `vaults` entries of mode read). The AO stages them into the job's directory. */
	vault_reads?: string[];
	needs_ner?: boolean;
	explore_k?: boolean;
}
export interface CreatedJob { job_id: string; state: JobState; confidential: boolean; upload_url?: string; upload_expires_at?: string }
export interface SavedKey { key_id: string; /** Only for kind vault_key; NOT the key_id. */ vault_id?: string | null; name: string; kind: KeyKind; column_hint?: string | null; created_at: string; last_used_at?: string | null; revoked_at?: string | null }
export interface Vault { vault_id: string; name: string; column_hint: string; version: number; locked_by_job?: string | null; updated_at?: string }
export interface AuditEntry { at: string; key_id: string; job_id: string; action: "created" | "released_to_job" | "revoked" | "vault_locked" | "vault_version_committed" | "detokenize" }

export class AoError extends Error {
	constructor(public status: number, public code: string, message: string) {
		super(message);
		this.name = "AoError";
	}
}

export interface AoClientOptions {
	baseUrl: string;
	getToken: () => string | null | Promise<string | null>;
	fetchImpl?: typeof fetch;
	verifier?: MaaVerifier;
}

export class AoClient {
	private f: (input: string, init?: RequestInit) => Promise<Response>;
	private verifier: MaaVerifier;
	constructor(private o: AoClientOptions) {
		this.f = o.fetchImpl ?? ((input, init) => fetch(input, init));
		this.verifier = o.verifier ?? defaultMaaVerifier;
	}

	private url(path: string, q?: Record<string, string | number>) {
		const qs = q ? "?" + new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)])).toString() : "";
		return `${this.o.baseUrl}${path}${qs}`;
	}

	private async req<T>(method: string, path: string, opts: { body?: unknown; q?: Record<string, string | number>; auth?: boolean } = {}): Promise<T> {
		const headers: Record<string, string> = {};
		if (opts.auth !== false) {
			const t = await this.o.getToken();
			if (!t) throw new AoError(401, "UNAUTHENTICATED", "Not signed in.");
			headers.Authorization = `Bearer ${t}`;
		}
		if (opts.body !== undefined) headers["Content-Type"] = "application/json";
		const res = await this.f(this.url(path, opts.q), { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
		if (!res.ok) {
			let code = `HTTP_${res.status}`, message = `${method} ${path} failed (HTTP ${res.status})`;
			try {
				const b = await res.json();
				if (b?.code) code = b.code;
				if (b?.message) message = b.message;
			} catch { /* no JSON body */ }
			throw new AoError(res.status, code, message);
		}
		if (res.status === 204 || res.status === 202 && !res.headers.get("content-type")?.includes("json")) return undefined as T;
		const text = await res.text();
		return (text ? JSON.parse(text) : undefined) as T;
	}

	healthz() { return this.req<void>("GET", "/healthz", { auth: false }); }
	attestation(nonce: string) { return this.req<AoAttestation>("GET", "/attestation", { q: { nonce }, auth: false }); }

	/** Fresh nonce, fetch, verify. Throws AttestationError if anything is off. */
	async attest(): Promise<VerifiedAo> {
		const nonce = newNonce();
		return verifyAoAttestation(await this.attestation(nonce), nonce, this.verifier);
	}

	createJob(r: JobRequest) { return this.req<CreatedJob>("POST", "/jobs", { body: r }); }
	listJobs(limit = 50) { return this.req<Job[]>("GET", "/jobs", { q: { limit } }); }
	getJob(id: string) { return this.req<Job>("GET", `/jobs/${encodeURIComponent(id)}`); }
	deleteJob(id: string) { return this.req<void>("DELETE", `/jobs/${encodeURIComponent(id)}`); }

	/**
	 * Hand K_user to the AO. Attest first; on 412 (the AO's key rotated between
	 * attest and send) re-attest once and wrap again. 409 means write-once: not retried.
	 */
	async sendJobKey(jobId: string, kUser: Uint8Array, onAttested?: (v: VerifiedAo) => void): Promise<VerifiedAo> {
		for (let attempt = 0; ; attempt++) {
			const v = await this.attest();
			onAttested?.(v);
			const wrapped = await wrapKey(v.publicKey, kUser, wrapLabel.job(jobId));
			try {
				await this.req<void>("POST", `/jobs/${encodeURIComponent(jobId)}/key`, { body: { wrapped_key: wrapped, ao_key_fingerprint: v.fingerprint } });
				return v;
			} catch (e) {
				if (e instanceof AoError && e.status === 412 && attempt === 0) continue;
				throw e;
			}
		}
	}

	uploaded(jobId: string, objects: { name: string; bytes: number; sha256: string }[]) {
		return this.req<void>("POST", `/jobs/${encodeURIComponent(jobId)}/uploaded`, { body: { objects } });
	}
	/**
	 * A fresh upload SAS for a job still in CREATED (contracts/openapi/ao.yaml). POST /jobs
	 * hands out the first link, valid about an hour; an interrupted or slow upload outlives
	 * it. Answers 409 once the job has left CREATED: nothing may be uploaded any more.
	 */
	uploadUrl(jobId: string) { return this.req<{ upload_url: string; upload_expires_at?: string }>("GET", `/jobs/${encodeURIComponent(jobId)}/upload`); }
	approve(jobId: string, choice: string) { return this.req<void>("POST", `/jobs/${encodeURIComponent(jobId)}/approve`, { body: { choice } }); }
	/** Read-only link to measure/ while AWAITING_APPROVAL (409 otherwise). */
	grid(jobId: string) { return this.req<{ grid_url: string; expires_at: string }>("GET", `/jobs/${encodeURIComponent(jobId)}/grid`); }
	download(jobId: string) { return this.req<{ download_url: string; expires_at: string }>("GET", `/jobs/${encodeURIComponent(jobId)}/download`); }

	listKeys() { return this.req<SavedKey[]>("GET", "/keys"); }
	/** Generates the key here, wraps it to the attested AO, sends it. The bytes are zeroed and never kept. */
	async saveKey(p: { name: string; kind: KeyKind; columnHint?: string }): Promise<SavedKey> {
		const key = generateKeyBytes();
		try {
			const requestId = crypto.randomUUID();
			const v = await this.attest();
			const wrapped = await wrapKey(v.publicKey, key, wrapLabel.registry(requestId));
			return await this.req<SavedKey>("POST", "/keys", {
				body: { request_id: requestId, name: p.name, kind: p.kind, column_hint: p.columnHint, wrapped_key: wrapped, ao_key_fingerprint: v.fingerprint },
			});
		} finally {
			key.fill(0);
		}
	}
	deleteKey(keyId: string) { return this.req<void>("DELETE", `/keys/${encodeURIComponent(keyId)}`); }
	keyAudit() { return this.req<AuditEntry[]>("GET", "/keys/audit"); }
	listVaults() { return this.req<Vault[]>("GET", "/vaults"); }
	detokenize(vaultId: string, r: JobRequest) { return this.req<CreatedJob>("POST", `/vaults/${encodeURIComponent(vaultId)}/detokenize`, { body: r }); }
}

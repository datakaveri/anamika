/**
 * Flow A end to end: plan -> create job -> key to the attested AO -> seal and
 * upload to Blob -> /uploaded; and, later, SAS -> decrypt -> file.
 *
 * Dependencies are injected so the order of operations (the part that matters
 * for safety: the key goes only after a verified attestation, the plaintext
 * never goes to the AO) is unit-tested without a network or workers.
 */
import type { AoClient, CreatedJob, JobRequest } from "./ao/aoClient";
import {
	deriveBundleKeys, generateKeyBytes, type BundleKeys,
} from "./bundle/bundleCrypto";
import type { ApplicationId, BundleManifest, KeyKind, ManifestKey, ManifestVault } from "./bundle/manifest";
import { buildManifest, type PrepInput, type PrepPlan, type UploadedObject } from "./prep/bundlePrep";
import { idbGet, idbPut, STORE_OUTPUT_KEYS } from "@/utils/idb";

/** How one protected column gets its key. */
export type ColumnKeyChoice =
	| { column: string; table?: string; kind: KeyKind; mode: "job" }
	| { column: string; table?: string; kind: KeyKind; mode: "saved"; keyId: string }
	| { column: string; table?: string; kind: KeyKind; mode: "save-new"; name: string };

export interface SubmitArgs {
	ao: Pick<AoClient, "createJob" | "sendJobKey" | "uploaded" | "saveKey">;
	input: PrepInput;
	plan: PrepPlan;
	application: ApplicationId;
	/** The application's own config, exactly as the application reads it. Goes in the encrypted manifest only. */
	config: Record<string, unknown>;
	columnKeys?: ColumnKeyChoice[];
	exploreK?: boolean;
	needsNer?: boolean;
	/** Vaults the job reads or writes (reversal reads one). Recorded in the encrypted manifest. */
	vaults?: ManifestVault[];
	/** Replaces POST /jobs, e.g. with POST /vaults/{id}/detokenize for a reversal. */
	createJob?: (r: JobRequest) => Promise<CreatedJob>;
	dataType?: JobRequest["data_type"];
	upload: (a: { input: PrepInput; plan: PrepPlan; manifest: BundleManifest; keys: Pick<BundleKeys, "input" | "manifest">; uploadUrl: string }) => Promise<UploadedObject[]>;
	onStage?: (s: "creating" | "attesting" | "uploading" | "confirming") => void;
	onCreated?: (j: CreatedJob) => void;
}

export interface SubmittedJob {
	jobId: string;
	confidential: boolean;
	manifest: BundleManifest;
	keys: Pick<BundleKeys, "output" | "summary">;
}

export async function submitJob(a: SubmitArgs): Promise<SubmittedJob> {
	// Resolve registry keys first: "Save this key as…" must have a key id before the job names it.
	const slots: { slot: string; key_id: string; entry: ManifestKey }[] = [];
	for (const c of a.columnKeys ?? []) {
		if (c.mode === "job") continue;
		let keyId: string;
		if (c.mode === "saved") keyId = c.keyId;
		else keyId = (await a.ao.saveKey({ name: c.name, kind: c.kind, columnHint: c.column })).key_id;
		const slot = `key-${String(slots.length).padStart(2, "0")}`;
		const entry: ManifestKey = { slot, column: c.column, kind: c.kind };
		if (c.table) entry.table = c.table;
		slots.push({ slot, key_id: keyId, entry });
	}

	const request: JobRequest = {
		request_version: 1,
		application: a.application,
		source: { kind: "upload", byte_size: Math.max(1, a.plan.byteSize), part_count: a.plan.partCount, ...(a.plan.rowCount !== undefined ? { row_count: a.plan.rowCount } : {}) },
		needs_ner: !!a.needsNer,
		explore_k: !!a.exploreK,
	};
	if (a.dataType) request.data_type = a.dataType;
	if (slots.length) request.keys = slots.map((s) => ({ slot: s.slot, key_id: s.key_id }));

	a.onStage?.("creating");
	const job = await (a.createJob ?? a.ao.createJob.bind(a.ao))(request);
	a.onCreated?.(job);
	if (!job.upload_url) throw new Error("The AO did not return an upload link.");

	const kUser = generateKeyBytes();
	try {
		const keys = await deriveBundleKeys(kUser);
		const manifest = buildManifest(a.plan, {
			jobId: job.job_id, application: a.application, config: a.config,
			keys: slots.map((s) => s.entry), vaults: a.vaults, needsNer: a.needsNer,
		});
		a.onStage?.("attesting");
		await a.ao.sendJobKey(job.job_id, kUser); // throws, sending nothing, if attestation fails
		a.onStage?.("uploading");
		const objects = await a.upload({ input: a.input, plan: a.plan, manifest, keys, uploadUrl: job.upload_url });
		a.onStage?.("confirming");
		await a.ao.uploaded(job.job_id, objects);
		return { jobId: job.job_id, confidential: job.confidential, manifest, keys: { output: keys.output, summary: keys.summary } };
	} finally {
		kUser.fill(0); // only the non-extractable derived handles outlive this call
	}
}

// ---- keeping the output keys for later --------------------------------------
// Non-extractable CryptoKeys go into IndexedDB (as the middleware flow does for
// its output keys), so the user can come back and download without K_user ever
// being stored as bytes. Clearing site data loses them, and with them the
// ability to open the output: that is the point of the design.

const secretsId = (jobId: string) => `anamika:${jobId}`;

export async function saveJobSecrets(s: SubmittedJob): Promise<void> {
	await idbPut(STORE_OUTPUT_KEYS, { runId: secretsId(s.jobId), jobId: s.jobId, manifest: s.manifest, keys: s.keys, savedAt: Date.now() });
}

export async function loadJobSecrets(jobId: string): Promise<SubmittedJob | undefined> {
	const r = await idbGet<any>(STORE_OUTPUT_KEYS, secretsId(jobId));
	return r ? { jobId, confidential: true, manifest: r.manifest, keys: r.keys } : undefined;
}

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
import { AoError } from "./ao/aoClient";
import { LinkExpiredError } from "./transfer/blobUpload";
import { idbProgressStore, newRecord, planDigest, serialWriter, type ObjectProgress, type ProgressStore, type UploadRecord } from "./transfer/uploadProgress";
import { idbGet, idbPut, STORE_OUTPUT_KEYS } from "@/utils/idb";

/** How one protected column gets its key. */
export type ColumnKeyChoice =
	| { column: string; table?: string; kind: KeyKind; mode: "job" }
	| { column: string; table?: string; kind: KeyKind; mode: "saved"; keyId: string; /** The saved vault key's vault_id (vault_key only). */ vaultId?: string | null }
	| { column: string; table?: string; kind: KeyKind; mode: "save-new"; name: string };

export type UploadFn = (a: {
	input: PrepInput; plan: PrepPlan; manifest: BundleManifest;
	keys: Pick<BundleKeys, "input" | "manifest">;
	uploadUrl: string;
	progress?: Record<string, ObjectProgress>;
	onObject?: (p: ObjectProgress) => void;
}) => Promise<UploadedObject[]>;

export interface SubmitArgs {
	ao: Pick<AoClient, "createJob" | "sendJobKey" | "uploaded" | "saveKey"> & Partial<Pick<AoClient, "uploadUrl" | "listVaults">>;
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
	upload: UploadFn;
	/** Where the resumable record goes. Defaults to IndexedDB; a failing store only costs resumability. */
	progressStore?: ProgressStore;
	/** Shown in the "re-select your data" prompt after a reload. */
	label?: string;
	folder?: boolean;
	/** How the wizard classified the data, so a resume can reproduce it. */
	prep?: UploadRecord["prep"];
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
	// A saved tokenisation key is a saved VAULT: the job writes the column's tokens into it, so
	// reversal is possible later. Its manifest entry is under `vaults` (mode write), not `keys`,
	// and the registry's vault_key id is the vault id. A "job" choice never reaches here: tokens
	// are issued and the vault is discarded with the job.
	const slots: { slot: string; key_id: string }[] = [];
	const keyEntries: ManifestKey[] = [];
	const vaultEntries: ManifestVault[] = [...(a.vaults ?? [])];
	const vaultWrites: string[] = [];
	for (const c of a.columnKeys ?? []) {
		if (c.mode === "job") continue;
		let keyId: string;
		let vaultId: string | null | undefined;
		if (c.mode === "saved") {
			keyId = c.keyId;
			vaultId = c.vaultId;
		} else {
			const k = await a.ao.saveKey({ name: c.name, kind: c.kind, columnHint: c.column });
			keyId = k.key_id;
			vaultId = k.vault_id;
		}
		const slot = `key-${String(slots.length).padStart(2, "0")}`;
		slots.push({ slot, key_id: keyId });
		if (c.kind === "vault_key") {
			// The slot carries the vault KEY (job request `keys` takes key_id); the vault itself
			// is named by vault_id (manifest vaults[].vault_id and `vault_writes`), a different uuid.
			if (!vaultId) throw new Error(`The saved key for "${c.column}" has no vault id; save it again as a tokenisation vault.`);
			// A new vault starts at version 0; a reused one continues from GET /vaults' version.
			const base = c.mode === "saved" ? (await a.ao.listVaults?.().catch(() => []))?.find((v) => v.vault_id === vaultId)?.version ?? 0 : 0;
			const v: ManifestVault = { slot, vault_id: vaultId, base_version: base, column: c.column, mode: "write" };
			if (c.table) v.table = c.table;
			vaultEntries.push(v);
			vaultWrites.push(vaultId);
		} else {
			const entry: ManifestKey = { slot, column: c.column, kind: c.kind };
			if (c.table) entry.table = c.table;
			keyEntries.push(entry);
		}
	}

	const request: JobRequest = {
		request_version: 1,
		application: a.application,
		source: { kind: "upload", byte_size: Math.max(1, a.plan.byteSize), part_count: a.plan.partCount, ...(a.plan.rowCount !== undefined ? { row_count: a.plan.rowCount } : {}) },
		needs_ner: !!a.needsNer,
		explore_k: !!a.exploreK,
	};
	if (a.dataType) request.data_type = a.dataType;
	if (slots.length) request.keys = slots;
	if (vaultWrites.length) request.vault_writes = vaultWrites;
	// A vault the job reads without writing (a reversal): the AO stages it, as it does the written ones.
	const vaultReads = [...new Set(vaultEntries.filter((v) => v.mode === "read").map((v) => v.vault_id))];
	if (vaultReads.length) request.vault_reads = vaultReads;

	a.onStage?.("creating");
	const job = await (a.createJob ?? a.ao.createJob.bind(a.ao))(request);
	a.onCreated?.(job);
	if (!job.upload_url) throw new Error("The AO did not return an upload link.");

	const kUser = generateKeyBytes();
	try {
		const keys = await deriveBundleKeys(kUser);
		const manifest = buildManifest(a.plan, {
			jobId: job.job_id, application: a.application, config: a.config,
			keys: keyEntries, vaults: vaultEntries, needsNer: a.needsNer,
		});
		a.onStage?.("attesting");
		await a.ao.sendJobKey(job.job_id, kUser); // throws, sending nothing, if attestation fails
		// From here a reload must not lose the job: the key is with the AO, so what is
		// needed to finish is the derived (non-extractable) handles, the manifest and
		// per-object progress. See transfer/uploadProgress.ts.
		const store = a.progressStore ?? idbProgressStore;
		const record = newRecord({
			jobId: job.job_id, application: a.application, confidential: job.confidential, manifest,
			planDigest: await planDigest(a.plan), keys, label: a.label ?? "your data", folder: !!a.folder, prep: a.prep,
		});
		await store.put(record).catch(() => undefined);
		a.onStage?.("uploading");
		const objects = await driveUpload({ ao: a.ao, record, store, input: a.input, plan: a.plan, uploadUrl: job.upload_url, upload: a.upload });
		a.onStage?.("confirming");
		await a.ao.uploaded(job.job_id, objects);
		await store.delete(job.job_id).catch(() => undefined);
		return { jobId: job.job_id, confidential: job.confidential, manifest, keys: { output: keys.output, summary: keys.summary } };
	} finally {
		kUser.fill(0); // only the non-extractable derived handles outlive this call
	}
}

/**
 * Run the upload, and when Blob refuses the SAS (it lapses in about an hour) ask
 * the AO for a new one and carry on from the recorded progress, a few times.
 */
async function driveUpload(a: {
	ao: Partial<Pick<AoClient, "uploadUrl">>; record: UploadRecord; store: ProgressStore;
	input: PrepInput; plan: PrepPlan; uploadUrl: string; upload: UploadFn;
}): Promise<UploadedObject[]> {
	const w = serialWriter(a.store, a.record);
	let url = a.uploadUrl;
	for (let attempt = 0; ; attempt++) {
		try {
			const objects = await a.upload({
				input: a.input, plan: a.plan, manifest: a.record.manifest, keys: a.record.keys,
				uploadUrl: url, progress: a.record.objects, onObject: w.update,
			});
			await w.flush();
			return objects;
		} catch (e) {
			await w.flush();
			if (!(e instanceof LinkExpiredError)) throw e;
			if (attempt >= 3) throw new Error("The upload link keeps expiring. Try again from the interrupted-upload list.");
			url = await freshUploadUrl(a.ao, a.record.jobId);
		}
	}
}

async function freshUploadUrl(ao: Partial<Pick<AoClient, "uploadUrl">>, jobId: string): Promise<string> {
	if (!ao.uploadUrl) throw new Error("The upload link expired.");
	try {
		return (await ao.uploadUrl(jobId)).upload_url;
	} catch (e) {
		// 409 is the AO saying the job is past CREATED (confirmed, cancelled or failed): a new
		// link is refused on purpose, so say what that means rather than the bare status.
		if (e instanceof AoError && e.status === 409) {
			throw new Error("This job can no longer take uploads (it has already moved on or been cancelled), so no new upload link can be issued. Delete the job and start it again.");
		}
		throw e;
	}
}

/**
 * Finish an upload interrupted by a reload or a failure. The caller re-prepares
 * the re-selected data into `plan`; a different file would still seal and
 * upload cleanly (every part authenticates on its own) and only fail inside the
 * VM, so it is refused here by the plan digest. No key is sent: the AO has it.
 */
export async function resumeUpload(a: {
	ao: Pick<AoClient, "uploaded" | "uploadUrl">;
	record: UploadRecord; input: PrepInput; plan: PrepPlan; upload: UploadFn;
	progressStore?: ProgressStore;
	onStage?: (s: "uploading" | "confirming") => void;
}): Promise<SubmittedJob> {
	const store = a.progressStore ?? idbProgressStore;
	if ((await planDigest(a.plan)) !== a.record.planDigest) {
		throw new Error("These are not the files that were being uploaded: their contents differ. Select the same, unchanged data, or delete this job and start again.");
	}
	a.onStage?.("uploading");
	// A fresh link first: the one from the first attempt is almost certainly gone.
	const objects = await driveUpload({ ao: a.ao, record: a.record, store, input: a.input, plan: a.plan, uploadUrl: await freshUploadUrl(a.ao, a.record.jobId), upload: a.upload });
	a.onStage?.("confirming");
	await a.ao.uploaded(a.record.jobId, objects);
	await store.delete(a.record.jobId).catch(() => undefined);
	const { output, summary } = a.record.keys;
	return { jobId: a.record.jobId, confidential: a.record.confidential, manifest: a.record.manifest, keys: { output, summary } };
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

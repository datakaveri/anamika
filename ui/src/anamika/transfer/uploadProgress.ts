/**
 * What survives a page reload mid-upload, and what does not.
 *
 * Kept in IndexedDB, per job:
 *   - the four derived bundle keys as NON-EXTRACTABLE CryptoKeys. Resuming has to
 *     seal the parts that are still missing (k_input) and, if it was not yet
 *     sent, the manifest (k_manifest); the output/summary keys are what the user
 *     needs afterwards to open the result. K_user itself is NOT kept: it was
 *     handed to the attested AO before the first byte went up, and nothing here
 *     needs the raw bytes. A handle that can decrypt but whose bytes JavaScript
 *     can never read is the same exposure the middleware flow already accepts for
 *     its output key.
 *   - the manifest (it holds column names and the config; it stays in this
 *     browser exactly as the output keys do) and a digest of the plan, so a
 *     re-selected file that is not the same data is refused.
 *   - per object: the GCM nonce used, the blocks Blob confirmed, and, once
 *     committed, its size and ciphertext digest. A nonce is not secret. Keeping
 *     it lets a resumed run re-seal a half-sent part to the same bytes (same key,
 *     same AAD, same plaintext, digest-checked against the plan), so blocks
 *     already in Blob remain valid and no nonce is ever reused with different
 *     plaintext. Without it every interrupted part would restart from block 0.
 *
 * What is deliberately not kept: the data (the user re-selects the files) and
 * the SAS (it lapses in about an hour; a fresh one is requested on resume).
 */
import type { BundleKeys } from "../bundle/bundleCrypto";
import { canonicalJson, type ApplicationId, type BundleManifest } from "../bundle/manifest";
import { sha256Hex } from "../bundle/bundleCrypto";
import type { PrepPlan, UploadedObject } from "../prep/bundlePrep";
import type { WizardFormat } from "../prep/wizardInput";
import { idbDelete, idbGet, idbGetAll, idbPut, STORE_OUTPUT_KEYS } from "@/utils/idb";

export interface ObjectProgress {
	name: string;
	/** 12-byte GCM nonce of the ciphertext the blocks below belong to. */
	nonce: number[];
	blockSize: number;
	blocksDone: number[];
	/** Set once Put Block List succeeded: this object needs nothing more. */
	committed?: { bytes: number; sha256: string };
}

export interface UploadRecord {
	runId: string;
	jobId: string;
	application: ApplicationId;
	confidential: boolean;
	manifest: BundleManifest;
	planDigest: string;
	keys: BundleKeys;
	/** For the "re-select these" prompt only. */
	label: string;
	folder: boolean;
	/**
	 * Set when the wizard classified the data (its own sheets, documents and folder
	 * rules). A resume must classify the re-selected files the same way or the plan
	 * digest cannot match; absent means the standalone page's name-based rules.
	 */
	prep?: { app: ApplicationId; format: WizardFormat };
	objects: Record<string, ObjectProgress>;
	createdAt: number;
	updatedAt: number;
}

/** Injected so the logic is testable without IndexedDB. */
export interface ProgressStore {
	put(r: UploadRecord): Promise<void>;
	get(jobId: string): Promise<UploadRecord | undefined>;
	list(): Promise<UploadRecord[]>;
	delete(jobId: string): Promise<void>;
}

// Same object store as the saved output keys (no schema bump), under its own id prefix.
const PREFIX = "anamika-upload:";
const isRecord = (x: any): x is UploadRecord => typeof x?.runId === "string" && x.runId.startsWith(PREFIX);

export const idbProgressStore: ProgressStore = {
	put: (r) => idbPut(STORE_OUTPUT_KEYS, r),
	get: async (jobId) => {
		const r = await idbGet<UploadRecord>(STORE_OUTPUT_KEYS, PREFIX + jobId);
		return r && isRecord(r) ? r : undefined;
	},
	list: async () => (await idbGetAll<UploadRecord>(STORE_OUTPUT_KEYS)).filter(isRecord).sort((a, b) => b.updatedAt - a.updatedAt),
	delete: (jobId) => idbDelete(STORE_OUTPUT_KEYS, PREFIX + jobId),
};

export const memoryProgressStore = (): ProgressStore & { rows: Map<string, UploadRecord> } => {
	const rows = new Map<string, UploadRecord>();
	return {
		rows,
		put: async (r) => void rows.set(r.jobId, { ...r, objects: structuredClone(r.objects) }), // CryptoKeys are not cloned: they are handles
		get: async (id) => rows.get(id),
		list: async () => [...rows.values()],
		delete: async (id) => void rows.delete(id),
	};
};

export const newRecord = (a: {
	jobId: string; application: ApplicationId; confidential: boolean; manifest: BundleManifest; planDigest: string; keys: BundleKeys; label: string; folder: boolean; prep?: UploadRecord["prep"];
}): UploadRecord => ({
	runId: PREFIX + a.jobId, jobId: a.jobId, application: a.application, confidential: a.confidential, manifest: a.manifest, planDigest: a.planDigest,
	keys: a.keys, label: a.label, folder: a.folder, ...(a.prep ? { prep: a.prep } : {}), objects: {}, createdAt: Date.now(), updatedAt: Date.now(),
});

/**
 * What the data is, independent of any key or job: the structure and every
 * part's plaintext digest. A re-selected input must reproduce it exactly.
 */
export async function planDigest(plan: PrepPlan): Promise<string> {
	const body = plan.kind === "rows"
		? { kind: "rows", n: plan.partCount, tables: plan.tables!.map(({ name, header, parts }) => ({ name, header, parts })) }
		: { kind: "files", n: plan.partCount, files: plan.files };
	return sha256Hex(new TextEncoder().encode(canonicalJson(body)));
}

/** One progress write in flight at a time and in order, so a slow disk cannot reorder block records. */
export function serialWriter(store: ProgressStore, record: UploadRecord) {
	let chain: Promise<void> = Promise.resolve();
	return {
		update(p: ObjectProgress) {
			record.objects[p.name] = p;
			record.updatedAt = Date.now();
			const snapshot: UploadRecord = { ...record, objects: { ...record.objects } };
			chain = chain.then(() => store.put(snapshot)).catch(() => undefined); // losing a write only costs a re-sent block
		},
		flush: () => chain,
	};
}

/** Committed objects, as POST /uploaded wants them. */
export const committedObjects = (r: UploadRecord): UploadedObject[] =>
	Object.values(r.objects).filter((o) => o.committed).map((o) => ({ name: o.name, ...o.committed! }));

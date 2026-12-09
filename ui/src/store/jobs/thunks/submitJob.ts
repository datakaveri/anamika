import { buildJobKeys, encryptJobUrls, JobKeyMaterial } from "@/utils/jobCrypto";
import { fetchAttestationApi } from "@/store/fleet/thunks/fetchFleetKeysThunk";
import { createJobApi } from "./jobsApi";
import { configNeedsNer } from "@/utils/needsNer";
import type {
	CreateJobRequest,
	CreateJobResponse,
	EncryptedUrls,
	JobApplication,
	JobIngestMode,
} from "@/types/jobTypes";
import type { VerifiedMiddleware } from "@/types/fleetTypes";
import { ENCLAVE_UPLOAD_SCHEME } from "@/types/directUploadTypes";

export interface SubmitJobParams {
	application: JobApplication;
	ingestMode: JobIngestMode;
	/** Plaintext pipeline config. Fernet-encrypted here, never sent in the clear. */
	configBuffer: ArrayBuffer;
	filename: string;
	/** Upload mode only — csv | json | excel | dicom. */
	format?: string;
	/**
	 * Blob mode: all three are real URLs and are encrypted into the job.
	 * Upload mode: blobUrl is ignored and replaced with enclave://upload/<job_id>
	 * once the job exists, because it embeds an id that does not exist yet.
	 */
	urls: { blobUrl: string; keyVaultUrl: string; outputContainerUrl: string };
	/** The verified middleware identity, if the caller already has a fresh one. */
	middleware?: VerifiedMiddleware | null;
}

export interface SubmitJobResult {
	job: CreateJobResponse;
	/** Caller owns this: it holds the keys the upload and the output decrypt need. */
	material: JobKeyMaterial;
	/** Upload mode only — pass straight to POST /jobs/<id>/upload/init. */
	urlsCiphertext: EncryptedUrls | null;
}

/**
 * Create a job.
 *
 * One attestation, one wrapped key, and no retry: nothing here can go stale
 * between verifying and submitting. The browser's counterparty is the
 * middleware, whose key is fixed for the job's lifetime — where the old flow had
 * to cover a fleet whose members could rotate keys or be chosen after the fact.
 *
 * Once this returns, the browser's obligation to the job is over. The user can
 * close the tab as soon as any upload finishes; the middleware attests the
 * processing enclave itself, over RA-TLS, at dispatch.
 */
export async function submitJob(params: SubmitJobParams): Promise<SubmitJobResult> {
	const middleware = params.middleware ?? (await fetchAttestationApi());
	const isUpload = params.ingestMode === "upload";

	// Read before the config is encrypted (2026-11-22): tells the middleware to
	// boot the NER TEE for this job. See utils/needsNer.ts.
	const needsNer = configNeedsNer(params.configBuffer);
	const built = await buildJobKeys(params.configBuffer, middleware);

	try {
		const request: CreateJobRequest = {
			application: params.application,
			ingest_mode: params.ingestMode,
			config_ciphertext: built.configCiphertext,
			filename: params.filename,
			base_iv: built.baseIvB64,
			output_base_iv: built.outputBaseIvB64,
			wrapped_key: built.wrappedKey,
			output_wrapped_key: built.outputWrappedKey,
			...(needsNer ? { needs_ner: true } : {}),
		};

		if (isUpload) {
			request.format = params.format;
		} else {
			// Blob mode has real URLs from the start, so they ride along with the job
			// and it queues immediately — there is no upload phase to attach them to.
			request.urls_ciphertext = await encryptJobUrls(built.material, params.urls);
		}

		const job = await createJobApi(request);

		// Upload mode: only now does the job_id exist, so only now can the blob URL
		// that embeds it be encrypted.
		const urlsCiphertext = isUpload
			? await encryptJobUrls(built.material, {
					...params.urls,
					blobUrl: `${ENCLAVE_UPLOAD_SCHEME}${job.job_id}`,
			  })
			: null;

		return { job, material: built.material, urlsCiphertext };
	} finally {
		// Unconditional: there is no late wrap to keep raw key bytes alive for.
		// The handles the caller keeps are non-extractable.
		built.material.dispose();
	}
}

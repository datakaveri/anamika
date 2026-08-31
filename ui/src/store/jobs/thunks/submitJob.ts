import { buildJobKeys, encryptJobUrls, JobKeyMaterial } from "@/utils/jobCrypto";
import { fetchFleetKeysApi } from "@/store/fleet/thunks/fetchFleetKeysThunk";
import { createJobApi } from "./jobsApi";
import { FleetRotatedError } from "@/types/jobTypes";
import type {
	CreateJobRequest,
	CreateJobResponse,
	EncryptedUrls,
	JobApplication,
	JobIngestMode,
} from "@/types/jobTypes";
import type { VerifiedTee } from "@/types/fleetTypes";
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
	/** Already-verified fleet, if the caller has a fresh one. Re-fetched on 409. */
	verifiedTees?: VerifiedTee[];
}

export interface SubmitJobResult {
	job: CreateJobResponse;
	/** Caller owns this: it holds the keys the upload and the output decrypt need. */
	material: JobKeyMaterial;
	/** Upload mode only — pass straight to POST /jobs/<id>/upload/init. */
	urlsCiphertext: EncryptedUrls | null;
	verifiedTees: VerifiedTee[];
	/**
	 * True when the job was created with no wrapped keys because the fleet was
	 * entirely powered down. The caller MUST run completeColdStart() once the
	 * job is queued, and must not dispose the material before then.
	 */
	coldStart: boolean;
}

async function submitOnce(
	params: SubmitJobParams,
	verifiedTees: VerifiedTee[]
): Promise<SubmitJobResult> {
	const isUpload = params.ingestMode === "upload";
	// A completely deallocated fleet attests to nothing, so there is nothing to
	// wrap for. Creating the job anyway is what makes the scheduler start an
	// enclave — it powers on for queue depth, and a job with no keys still counts.
	const coldStart = verifiedTees.length === 0;

	const built = await buildJobKeys(params.configBuffer, verifiedTees);

	try {
		const request: CreateJobRequest = {
			application: params.application,
			ingest_mode: params.ingestMode,
			config_ciphertext: built.configCiphertext,
			filename: params.filename,
			base_iv: built.baseIvB64,
			output_base_iv: built.outputBaseIvB64,
			// Omitted entirely on the cold path. Sending an empty map is not the
			// same thing: the middleware answers 409 "No usable keys" when keys are
			// present but none match, precisely so a client cannot slip into the
			// keep-your-tab-open path by accident. Leaving the field out is the
			// explicit way to ask for it.
			...(coldStart ? {} : { wrapped_keys: built.wrappedKeys }),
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

		// On the warm path the retained raw keys have no further use — the handles
		// the caller keeps are non-extractable. On the cold path they must survive
		// until an enclave is assigned and can be wrapped for, so disposal is the
		// caller's job via completeColdStart().
		if (!coldStart) {
			built.material.dispose();
		}

		return { job, material: built.material, urlsCiphertext, verifiedTees, coldStart };
	} catch (error) {
		built.material.dispose();
		throw error;
	}
}

/**
 * Create a job, retrying once against a freshly attested fleet.
 *
 * The fleet rotates its keys daily, so there is a small window in which the keys
 * fetched in step 1 are stale by the time the job is posted in step 3. The
 * middleware answers 409 for that, and the fix is mechanical — re-attest and
 * re-wrap. Retried once rather than in a loop: a second 409 means something
 * other than an unlucky rotation is wrong.
 */
export async function submitJob(params: SubmitJobParams): Promise<SubmitJobResult> {
	let tees = params.verifiedTees ?? [];
	if (tees.length === 0) {
		try {
			tees = (await fetchFleetKeysApi()).verified;
		} catch {
			// An empty or unavailable fleet is not fatal any more — it is the cold
			// case, and submitting is how the fleet gets woken up. A genuinely
			// broken middleware fails at createJob instead, with a real status code.
			tees = [];
		}
	}

	try {
		return await submitOnce(params, tees);
	} catch (error) {
		if (!(error instanceof FleetRotatedError)) throw error;

		// Every key we wrapped for was rotated out. Re-attest and try once more;
		// if the fleet is empty by then, this falls through to the cold path.
		let refreshed: VerifiedTee[] = [];
		try {
			refreshed = (await fetchFleetKeysApi()).verified;
		} catch {
			refreshed = [];
		}
		return submitOnce(params, refreshed);
	}
}

import { verifyJwtWithMAA } from "@/components/ReusableComponents/MAAVerification/MAAVerification";
import {
	extractPublicKeyFromJwtClaims,
	teePublicKeyFingerprint,
} from "@/utils/cryptoUtils";
import type { JobKeyMaterial } from "@/utils/jobCrypto";
import type { JobAssignment, JobStatusResponse } from "@/types/jobTypes";
import { isTerminalJobState } from "@/types/jobTypes";
import { getJobApi, submitJobKeyApi } from "./jobsApi";

/** How often to ask whether an enclave has been assigned yet. */
const POLL_INTERVAL_MS = 3000;
/**
 * How long to wait for a cold enclave.
 *
 * An Azure confidential VM takes a couple of minutes to boot and attest, and the
 * scheduler only starts one once the job is QUEUED. Ten minutes is generous
 * enough to absorb a slow boot without hanging the page forever if the fleet
 * cannot start at all.
 */
const ASSIGNMENT_TIMEOUT_MS = 10 * 60 * 1000;

export class ColdStartError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ColdStartError";
	}
}

/**
 * Verify an assignment's attestation and return the key it is safe to wrap for.
 *
 * Identical in substance to the fleet-wide check: the key comes out of the
 * MAA-signed token, and the middleware's own copies are compared only to catch a
 * substitution. Being on the cold path changes nothing about the trust model —
 * this enclave gets the data key, so it earns the same scrutiny.
 */
async function verifiedKeyFor(assignment: JobAssignment): Promise<string> {
	const result = await verifyJwtWithMAA(assignment.maa_jwt);
	const publicKeyPem = extractPublicKeyFromJwtClaims(result.claims);
	const fingerprint = await teePublicKeyFingerprint(publicKeyPem);

	if (assignment.public_key_pem) {
		const fromResponse = await teePublicKeyFingerprint(assignment.public_key_pem);
		if (fingerprint !== fromResponse) {
			throw new ColdStartError(
				`${assignment.tee_id}: public_key_pem does not match the key in the attestation token — refusing to wrap for it`
			);
		}
	}
	if (assignment.key_fingerprint && assignment.key_fingerprint !== fingerprint) {
		throw new ColdStartError(
			`${assignment.tee_id}: key_fingerprint does not match the attested public key — refusing to wrap for it`
		);
	}
	return publicKeyPem;
}

export interface ColdStartCallbacks {
	/** Queue position while waiting, so the UI can say something truthful. */
	onProgress?: (status: JobStatusResponse) => void;
}

/**
 * Wait for the scheduler to assign an enclave, then hand it the wrapped key.
 *
 * This is the path for a fleet that was entirely powered down at submit time.
 * The job is created with no wrapped keys, which is what puts it in the queue;
 * the scheduler starts an enclave *because* the queue is non-empty, and parks
 * the job in ASSIGNED until the browser supplies a key for that specific
 * enclave. The tab has to stay open for it — which is exactly the property
 * wrap-at-submit exists to avoid, and why this runs only when the fleet gave us
 * nothing to wrap for.
 */
export async function completeColdStart(
	jobId: string,
	material: JobKeyMaterial,
	callbacks: ColdStartCallbacks = {},
	signal?: AbortSignal
): Promise<void> {
	const deadline = Date.now() + ASSIGNMENT_TIMEOUT_MS;

	for (;;) {
		if (signal?.aborted) throw new ColdStartError("Cancelled while waiting for an enclave.");

		const status = await getJobApi(jobId);
		callbacks.onProgress?.(status);

		if (status.state === "ASSIGNED" && status.assignment) {
			const publicKeyPem = await verifiedKeyFor(status.assignment);
			const wrapped = await material.wrapFor(publicKeyPem);
			await submitJobKeyApi(jobId, {
				tee_id: status.assignment.tee_id,
				key_fingerprint: status.assignment.key_fingerprint,
				...wrapped,
			});
			return;
		}

		// KEYED or later means the handoff already happened — a duplicate call
		// would 409. Terminal means there is nothing left to key.
		if (status.state === "KEYED" || status.state === "DISPATCHING" || status.state === "RUNNING") {
			return;
		}
		if (isTerminalJobState(status.state)) {
			throw new ColdStartError(
				status.error || `The job ended as ${status.state} before an enclave was assigned.`
			);
		}

		if (Date.now() > deadline) {
			throw new ColdStartError(
				"No enclave became available within 10 minutes. The job is still queued — " +
					"it will run once one frees up, but this tab holds the only copy of the key, " +
					"so it cannot be completed after you close it."
			);
		}

		await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
	}
}

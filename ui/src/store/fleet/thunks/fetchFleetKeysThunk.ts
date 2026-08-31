import axios from "axios";
import { tee_url } from "@/environments/environments";
import { verifyJwtWithMAA } from "@/components/ReusableComponents/MAAVerification/MAAVerification";
import {
	extractPublicKeyFromJwtClaims,
	teePublicKeyFingerprint,
} from "@/utils/cryptoUtils";
import type {
	FleetKeysResponse,
	FleetTeeResponseEntry,
	VerifiedTee,
	RejectedTee,
} from "@/types/fleetTypes";

export interface FleetVerificationResult {
	verified: VerifiedTee[];
	rejected: RejectedTee[];
	total: number;
}

/**
 * Verify one fleet entry and return the key it is safe to encrypt to.
 *
 * The returned key comes out of the *verified attestation token*, not out of
 * `public_key_pem`. The distinction is the entire security property: the
 * middleware chooses what goes in `public_key_pem`, but it cannot forge a
 * MAA-signed token binding a key it controls to an attested enclave. Encrypting
 * to the response field would mean a compromised middleware could substitute its
 * own key and read every dataset that passes through it.
 *
 * `public_key_pem` is still compared, because a mismatch is not a cosmetic
 * inconsistency — it means the middleware is handing out a key the enclave never
 * attested to, which is exactly what a substitution attack looks like. Fail the
 * entry rather than quietly preferring the token.
 */
async function verifyFleetEntry(entry: FleetTeeResponseEntry): Promise<VerifiedTee> {
	const result = await verifyJwtWithMAA(entry.maa_jwt);
	const publicKeyPem = extractPublicKeyFromJwtClaims(result.claims);
	const fingerprint = await teePublicKeyFingerprint(publicKeyPem);

	if (entry.public_key_pem) {
		const fromResponse = await teePublicKeyFingerprint(entry.public_key_pem);
		if (fingerprint !== fromResponse) {
			throw new Error(
				"public_key_pem does not match the key in the attestation token — refusing to encrypt to it"
			);
		}
	}

	// The fingerprint is echoed back in wrapped_keys so the scheduler can tell
	// which keypair a wrap was made for. Sending one the key does not hash to
	// would make the job undispatchable, so catch the disagreement here.
	if (entry.key_fingerprint && entry.key_fingerprint !== fingerprint) {
		throw new Error(
			"key_fingerprint does not match the attested public key — refusing to encrypt to it"
		);
	}

	return {
		teeId: entry.tee_id,
		// The locally computed one, not the response's: it is the value that
		// provably matches the key actually being wrapped to.
		keyFingerprint: fingerprint,
		publicKeyPem,
		jwtExp: entry.jwt_exp,
		maaJwt: entry.maa_jwt,
	};
}

/**
 * GET /fleet/keys, then verify every enclave's attestation.
 *
 * Entries that fail are dropped, not downgraded: there is no path here that
 * encrypts to an unverified key. If nothing survives, this throws — a fleet that
 * cannot prove what it is running is unusable, not degraded.
 */
export const fetchFleetKeysApi = async (): Promise<FleetVerificationResult> => {
	const res = await axios.get<FleetKeysResponse>(`${tee_url.url}/fleet/keys`);
	const entries = res.data?.tees ?? [];

	// An empty fleet is NOT an attestation failure. Every enclave is deallocated
	// when nothing is queued, and a deallocated enclave has no attestation token
	// to offer — there is simply nothing to verify yet. Submitting a job is what
	// wakes one up, so reporting this as a failure would block the only action
	// that fixes it. The cold-start path in submitJob handles it from here.
	if (entries.length === 0) {
		return { verified: [], rejected: [], total: 0 };
	}

	// Verified in parallel: each is an independent signature check plus a JWKS
	// fetch, and a five-enclave fleet would otherwise serialise five round trips.
	const settled = await Promise.allSettled(entries.map(verifyFleetEntry));

	const verified: VerifiedTee[] = [];
	const rejected: RejectedTee[] = [];

	settled.forEach((outcome, i) => {
		if (outcome.status === "fulfilled") {
			verified.push(outcome.value);
			return;
		}
		const reason =
			outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
		rejected.push({ teeId: entries[i]?.tee_id ?? `entry-${i}`, reason });
		console.warn(`Fleet entry ${entries[i]?.tee_id} failed attestation: ${reason}`);
	});

	// Distinct from the empty case above: enclaves were offered and every one of
	// them failed verification. That is a real attestation failure and must stop
	// the flow — never fall back to encrypting for an unverified key.
	if (verified.length === 0) {
		throw new Error(
			`No enclave passed attestation (${rejected.length} of ${entries.length} rejected). ` +
				`First failure: ${rejected[0]?.reason ?? "unknown"}`
		);
	}

	return { verified, rejected, total: entries.length };
};

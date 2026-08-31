/** One enclave as returned by GET /fleet/keys. */
export interface FleetTeeResponseEntry {
	tee_id: string;
	public_key_pem: string;
	key_fingerprint: string;
	maa_jwt: string;
	jwt_exp: number;
}

export interface FleetKeysResponse {
	tees: FleetTeeResponseEntry[];
	count?: number;
}

/**
 * An enclave whose attestation token verified.
 *
 * `publicKeyPem` is the key read out of the *verified token*, never the
 * `public_key_pem` field of the response — see verifyFleetEntry.
 */
export interface VerifiedTee {
	teeId: string;
	keyFingerprint: string;
	publicKeyPem: string;
	jwtExp: number;
	/** The verified token itself, forwarded to the auth backend's MAA audit. */
	maaJwt: string;
}

/** One entry of the `wrapped_keys` map sent to POST /jobs. */
export interface WrappedKeyEntry {
	key_fingerprint: string;
	wrapped_key: string;
	output_wrapped_key: string;
}

/** An enclave that failed verification, kept so the UI can say which and why. */
export interface RejectedTee {
	teeId: string;
	reason: string;
}

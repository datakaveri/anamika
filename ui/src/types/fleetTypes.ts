/**
 * Response of GET /attestation.
 *
 * Unauthenticated by design: a user must be able to verify what this machine is
 * *before* trusting it with anything, including their identity. Every value here
 * is public.
 */
export interface AttestationResponse {
	maa_jwt: string;
	/**
	 * COMPARE ONLY — never wrap to this.
	 *
	 * The key that is actually used comes out of the verified `maa_jwt`. This
	 * field exists so the two can be checked against each other and the mismatch
	 * refused. Wrapping to it directly would let a compromised middleware
	 * substitute a key it holds and read every dataset that passes through.
	 */
	public_key: string;
	/** sha256 of the DER SPKI. */
	fingerprint: string;
	jwt_exp: number;
	key_wrap: string;
}

/**
 * The middleware, once its attestation has been verified.
 *
 * There is exactly one of these. The browser used to verify a fleet of
 * processing enclaves and wrap a key for each, because it had to know which
 * machine would run the job before one had been chosen. The middleware now runs
 * in its own confidential VM and attests the processing enclave itself over
 * RA-TLS at dispatch, so the browser verifies one party and wraps one key.
 */
export interface VerifiedMiddleware {
	/** Taken from inside the verified token, never from `public_key`. */
	publicKeyPem: string;
	fingerprint: string;
	jwtExp: number;
	maaJwt: string;
	/** False while reference values are unpublished — hardware verified, code identity not. */
	codeIdentityVerified: boolean;
	/**
	 * The verified token's own `iss` and `iat`, and its claims.
	 *
	 * Carried because the attestation page had nothing real to show without
	 * them: it was displaying `issuer.url` from configuration and `Date.now()`
	 * as "Issued At", neither of which came from the token it had just verified.
	 * A page whose purpose is to let someone inspect attestation evidence has to
	 * show the evidence, not values that merely look like it.
	 */
	issuer: string;
	issuedAt: number;
	claims: Record<string, unknown>;
}

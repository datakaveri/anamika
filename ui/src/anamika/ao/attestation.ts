/**
 * Attestation check for the AO, before any key is sent to it.
 *
 * THE ONE RULE (attestation.schema.json): the public key comes from INSIDE the
 * verified token. The `public_key` beside it and the fingerprint are for
 * comparison only; a mismatch is a hard failure, never "prefer one of them".
 * A caller that wraps a key for the unverified `public_key` has gained nothing:
 * the service would be vouching for itself, which is the one thing a TEE exists
 * to remove.
 *
 * Verification itself (signature against the pinned issuer's keys, SEV-SNP
 * hardware claims, optional launch-measurement pins) is the existing
 * verifyJwtWithMAA used for the middleware; it is injected so tests need no
 * network.
 */
import { extractPublicKeyFromJwtClaims, teePublicKeyFingerprint } from "@/utils/cryptoUtils";
import { importOaepPublicKey, pemToDer } from "../bundle/bundleCrypto";

export interface AoAttestation {
	attestation_version: number;
	maa_jwt: string;
	public_key: string;
	key_fingerprint: string;
	issued_at: string;
	expires_at: string;
	role?: "ao" | "coordinator" | "container";
	nonce_echo?: string | null;
	image_digest?: string | null;
}

export interface MaaResult {
	verified: boolean;
	claims: Record<string, any>;
	codeIdentityVerified: boolean;
}
export type MaaVerifier = (jwt: string) => Promise<MaaResult>;

export interface VerifiedAo {
	/** Imported from the TOKEN's key, never from the response body. */
	publicKey: CryptoKey;
	fingerprint: string;
	claims: Record<string, any>;
	codeIdentityVerified: boolean;
	/** True when the token itself carried the nonce (strongest binding). */
	nonceBoundInToken: boolean;
	expiresAt: string;
}

export class AttestationError extends Error {
	constructor(message: string) {
		super(`AO attestation failed: ${message}`);
		this.name = "AttestationError";
	}
}

const derEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export function newNonce(): string {
	const b = crypto.getRandomValues(new Uint8Array(24));
	return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); // 48 chars, within 16..128
}

export async function verifyAoAttestation(
	att: AoAttestation,
	nonce: string,
	verify: MaaVerifier,
	now: () => number = Date.now
): Promise<VerifiedAo> {
	if (!att || att.attestation_version !== 1) throw new AttestationError("unsupported attestation version");
	if (!att.maa_jwt) throw new AttestationError("response has no token");
	if (att.role && att.role !== "ao") throw new AttestationError(`this is a ${att.role}, not the AO`);
	if (!/^[0-9a-f]{64}$/.test(att.key_fingerprint ?? "")) throw new AttestationError("malformed fingerprint");
	if (att.nonce_echo !== nonce) throw new AttestationError("nonce was not echoed (a replayed response?)");
	const exp = Date.parse(att.expires_at);
	if (!Number.isFinite(exp) || exp <= now()) throw new AttestationError("attestation has expired");

	let result: MaaResult;
	try {
		result = await verify(att.maa_jwt);
	} catch (e) {
		throw new AttestationError(e instanceof Error ? e.message : String(e));
	}
	if (!result?.verified) throw new AttestationError("token was not verified");

	let tokenPem: string;
	try {
		tokenPem = extractPublicKeyFromJwtClaims(result.claims);
	} catch (e) {
		throw new AttestationError(e instanceof Error ? e.message : String(e));
	}
	const tokenDer = pemToDer(tokenPem);

	const fingerprint = await teePublicKeyFingerprint(tokenPem);
	if (fingerprint !== att.key_fingerprint) throw new AttestationError("fingerprint does not match the key inside the token");
	if (!att.public_key || !derEqual(pemToDer(att.public_key), tokenDer)) {
		throw new AttestationError("public_key differs from the key inside the token");
	}

	// If the token carries a nonce (client-payload, or the standard `nonce`
	// claim), it must be ours. Not required: the contract does not say where the
	// AO puts it, so the nonce_echo check above is the baseline.
	const payload = result.claims?.["x-ms-runtime"]?.["client-payload"] ?? {};
	const tokenNonce = payload.nonce ?? result.claims?.nonce;
	if (tokenNonce !== undefined && tokenNonce !== nonce) throw new AttestationError("the token was minted for another nonce");

	return {
		publicKey: await importOaepPublicKey(tokenDer),
		fingerprint,
		claims: result.claims,
		codeIdentityVerified: !!result.codeIdentityVerified,
		nonceBoundInToken: tokenNonce !== undefined,
		expiresAt: att.expires_at,
	};
}

/** The existing verifier, loaded on demand so importing this module stays light. */
export const defaultMaaVerifier: MaaVerifier = async (jwt) => {
	const { verifyJwtWithMAA } = await import("@/components/ReusableComponents/MAAVerification/MAAVerification");
	return verifyJwtWithMAA(jwt);
};

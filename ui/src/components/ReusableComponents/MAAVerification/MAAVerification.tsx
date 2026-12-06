import { jwtVerify, importJWK } from 'jose';
import axios from 'axios';
import { issuer } from '@/environments/environments';
import { decodeBase64Url } from '@/utils/jwtUtils';
import { validateAttestationPolicy, type PolicyResult } from './AttestationPolicyValidator';

export interface VerificationResult {
	verified: boolean;
	issuer: string;
	exp: number;
	iat: number;
	claims: Record<string, any>;
	/**
	 * False when the hardware was verified but WHICH CODE is running was not,
	 * because reference values are not published yet. The UI must surface this
	 * rather than reporting a flat "verified".
	 */
	codeIdentityVerified: boolean;
}

/**
 * `issuerUrl` is a pinned issuer chosen by the caller's build configuration, never read from the
 * token. It defaults to the fleet's issuer; the AO path passes the issuer its own VM attests
 * against (ANAMIKA_AO_MAA_ISSUER), because a shared MAA endpoint only signs for its own region.
 */
export const verifyJwtWithMAA = async (
	jwtToken: string,
	issuerUrl: string = issuer.url,
	// The fleet's policy by default; the AO passes its own (src/anamika/ao/aoPolicy.ts).
	policyCheck: (claims: any) => Promise<PolicyResult> | PolicyResult = validateAttestationPolicy,
): Promise<VerificationResult> => {
	const parts = jwtToken.split('.');
	if (parts.length !== 3) {
		throw new Error('Invalid JWT format');
	}

	const header = JSON.parse(decodeBase64Url(parts[0]));
	const kid = header.kid;

	if (!kid) {
		throw new Error('JWT header missing key ID (kid)');
	}

	// The JWKS URL is derived from the pinned issuer, never from the token.
	//
	// The token's own `jku` header used to be preferred here, which let a token
	// nominate the key that verifies it — a signature check that proves only
	// that the signer had a key, not that MAA signed it. Pinning to issuer.url
	// is what makes the signature mean anything.
	//
	// Both URLs below are the real Azure Attestation ones and both send
	// `Access-Control-Allow-Origin: *`, so this works from the browser with no
	// proxy. The previous spellings — `/.well-known/openid_configuration` with an
	// underscore, and `/.well-known/jwks` — are both 404s. That mattered more than
	// it looks: a 404 from this host carries no CORS headers, so the browser
	// refuses to expose the response and axios reports ERR_NETWORK. The old code
	// read that as a CORS problem and told the operator to build a backend proxy,
	// when the only fault was a mistyped path.
	let jwks: any = null;

	const jwksFromDiscovery = async (): Promise<any> => {
		const discovery = await axios.get(`${issuerUrl}/.well-known/openid-configuration`);
		const jwksUri: string | undefined = discovery.data?.jwks_uri;
		if (!jwksUri) {
			throw new Error('Discovery document has no jwks_uri');
		}
		// The discovery document is served by the pinned issuer, but pin the key
		// location too: a jwks_uri pointing somewhere else would reintroduce the
		// exact indirection removing `jku` was meant to close.
		if (new URL(jwksUri).origin !== new URL(issuerUrl).origin) {
			throw new Error(`Discovery document points jwks_uri off-issuer: ${jwksUri}`);
		}
		return (await axios.get(jwksUri)).data;
	};

	try {
		jwks = await jwksFromDiscovery();
	} catch (discoveryError: any) {
		// Azure Attestation serves its key set at /certs. Going straight there
		// covers a discovery document that is unavailable or malformed.
		try {
			jwks = (await axios.get(`${issuerUrl}/certs`)).data;
		} catch (certsError: any) {
			throw new Error(
				`Failed to fetch the attestation signing keys from ${issuerUrl}. ` +
					`Discovery: ${discoveryError?.message || 'failed'}. ` +
					`Direct /certs: ${certsError?.message || 'failed'}.`
			);
		}
	}

	if (!jwks) {
		throw new Error('Unable to fetch JWKS from any endpoint');
	}

	if (!jwks.keys || !Array.isArray(jwks.keys)) {
		throw new Error('Invalid JWKS format');
	}

	const key = jwks.keys.find((k: any) => k.kid === kid);
	if (!key) {
		throw new Error(`Key with kid ${kid} not found in JWKS`);
	}

	const publicKey = await importJWK(key, header.alg || 'RS256');
	
	let payload: any;
	try {
		const verifyResult = await jwtVerify(jwtToken, publicKey, {
			issuer: issuerUrl,
		});
		payload = verifyResult.payload;
	} catch (verifyError: any) {
		if (verifyError.code === 'ERR_JWT_EXPIRED') {
			throw new Error('JWT token has expired');
		} else if (verifyError.code === 'ERR_JWT_CLAIM_VALIDATION_FAILED') {
			throw new Error(`JWT claim validation failed: ${verifyError.message}`);
		} else {
			throw new Error(`JWT verification failed: ${verifyError.message || verifyError.toString()}`);
		}
	}

	// Outside the try above on purpose: that catch rewrites everything into
	// "JWT verification failed", which would disguise a launch-measurement or PCR
	// mismatch as a signature problem. A policy failure means the signature was
	// fine and the code running inside the enclave is not what we expect — the
	// operator needs to see that distinction.
	const policy = await policyCheck(payload);

	const claims: Record<string, any> = {};
	Object.keys(payload).forEach((key) => {
		if (key !== 'iss' && key !== 'exp' && key !== 'iat' && key !== 'nbf' && key !== 'aud') {
			claims[key] = payload[key];
		}
	});

	return {
		verified: true,
		issuer: payload.iss as string,
		exp: payload.exp as number,
		iat: payload.iat as number,
		claims,
		codeIdentityVerified: policy.codeIdentityVerified,
	};
};

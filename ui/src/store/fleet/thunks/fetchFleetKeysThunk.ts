import axios from "axios";
import { tee_url } from "@/environments/environments";
import { verifyJwtWithMAA } from "@/components/ReusableComponents/MAAVerification/MAAVerification";
import {
	extractPublicKeyFromJwtClaims,
	teePublicKeyFingerprint,
} from "@/utils/cryptoUtils";
import type { AttestationResponse, VerifiedMiddleware } from "@/types/fleetTypes";

/**
 * Fetch and verify the middleware's attestation.
 *
 * The key returned is the one extracted from the VERIFIED TOKEN. `public_key`
 * and `fingerprint` in the response are compared against it and a disagreement
 * is fatal — that comparison is the only thing preventing a compromised
 * middleware from handing out a key it controls and reading every dataset.
 *
 * Callers must treat a throw as "do not upload". Both middleware-side failure
 * modes answer 503:
 *   - "Attestation unavailable" — it cannot currently prove what it is.
 *   - "Identity unusable" — it cannot use its own private key, so anything
 *     wrapped for it could never be opened (fires after a deploy, until re-key).
 * Retrying later is correct; proceeding never is.
 */
export const fetchAttestationApi = async (): Promise<VerifiedMiddleware> => {
	let res;
	try {
		res = await axios.get<AttestationResponse>(`${tee_url.url}/attestation`);
	} catch (error) {
		if (axios.isAxiosError(error) && error.response?.status === 503) {
			const data = error.response.data as { title?: string; description?: string } | undefined;
			throw new Error(
				`${data?.title || "Attestation unavailable"}: ${
					data?.description || "the middleware cannot prove what it is right now."
				} Uploading is not safe until it can — please retry shortly.`
			);
		}
		throw new Error(
			`Could not reach the middleware's attestation endpoint: ${
				error instanceof Error ? error.message : String(error)
			}`
		);
	}

	const body = res.data;
	if (!body?.maa_jwt) {
		throw new Error("The attestation response contained no token.");
	}

	const result = await verifyJwtWithMAA(body.maa_jwt);
	const publicKeyPem = extractPublicKeyFromJwtClaims(result.claims);
	const fingerprint = await teePublicKeyFingerprint(publicKeyPem);

	if (body.public_key) {
		const fromResponse = await teePublicKeyFingerprint(body.public_key);
		if (fingerprint !== fromResponse) {
			throw new Error(
				"The advertised public_key does not match the key inside the attestation token — refusing to encrypt to it."
			);
		}
	}
	if (body.fingerprint && body.fingerprint !== fingerprint) {
		throw new Error(
			"The advertised fingerprint does not match the attested public key — refusing to encrypt to it."
		);
	}

	return {
		publicKeyPem,
		fingerprint,
		jwtExp: body.jwt_exp,
		maaJwt: body.maa_jwt,
		codeIdentityVerified: result.codeIdentityVerified ?? false,
		// From the verified token, not from the response body around it and not
		// from configuration. The attestation page renders these, so anything
		// taken from a less trustworthy source would be evidence in appearance
		// only.
		issuer: result.issuer,
		issuedAt: result.iat,
		claims: result.claims,
	};
};

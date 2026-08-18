import { jwtVerify, importJWK } from 'jose';
import axios from 'axios';
import { issuer } from '@/environments/environments';
import { decodeBase64Url } from '@/utils/jwtUtils';
//import { validateAttestationPolicy } from './AttestationPolicyValidator';

export interface VerificationResult {
	verified: boolean;
	issuer: string;
	exp: number;
	iat: number;
	claims: Record<string, any>;
}

export const verifyJwtWithMAA = async (jwtToken: string): Promise<VerificationResult> => {
	const parts = jwtToken.split('.');
	if (parts.length !== 3) {
		throw new Error('Invalid JWT format');
	}

	const header = JSON.parse(decodeBase64Url(parts[0]));
	const kid = header.kid;
	const jku = header.jku;
	
	if (!kid) {
		throw new Error('JWT header missing key ID (kid)');
	}

	let jwks: any = null;
	
	if (jku) {
		const jwksResponse = await axios.get(jku, {
			headers: { 'Accept': 'application/json' },
		});
		jwks = jwksResponse.data;
	}
	
	if (!jwks) {	
		const openIdConfigUrl = `${issuer.url}/.well-known/openid_configuration`;
		try {
			const openIdConfigResponse = await axios.get(openIdConfigUrl);
			const openIdConfig = openIdConfigResponse.data;
			const jwksUrl = openIdConfig.jwks_uri || `${issuer.url}/.well-known/jwks`;
			const jwksResponse = await axios.get(jwksUrl);
			jwks = jwksResponse.data;
		} catch (error: any) {
			const directJwksUrl = `${issuer.url}/.well-known/jwks`;
			try {
				const jwksResponse = await axios.get(directJwksUrl);
				jwks = jwksResponse.data;
			} catch (directError: any) {
				if (directError.code === 'ERR_NETWORK' || directError.message?.includes('CORS')) {
					throw new Error('CORS error: Cannot fetch JWKS from Azure Attestation endpoint. A backend proxy is required.');
				}
				throw new Error(`Failed to fetch JWKS: ${directError.message}`);
			}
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
			issuer: issuer.url,
		});
		payload = verifyResult.payload;
		console.log("JWT PAYLOAD:", payload);
		// await validateAttestationPolicy(payload);
	} catch (verifyError: any) {
		if (verifyError.code === 'ERR_JWT_EXPIRED') {
			throw new Error('JWT token has expired');
		} else if (verifyError.code === 'ERR_JWT_CLAIM_VALIDATION_FAILED') {
			throw new Error(`JWT claim validation failed: ${verifyError.message}`);
		} else {
			throw new Error(`JWT verification failed: ${verifyError.message || verifyError.toString()}`);
		}
	}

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
	};
};

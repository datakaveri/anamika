/**
 * Verifies the local dev attestation stub feeds the REAL production key path.
 *   python3 tools/mock_enclave.py --port 8787 &
 *   bun run tools/check-dev-attestation.ts
 */
import {
	extractPublicKeyFromJwtClaims,
	importRSAPublicKey,
	encryptWithRSA,
	arrayBufferToBase64,
	generateAesKey,
} from "../src/utils/cryptoUtils";

const base = process.env.TEE_URL || "http://localhost:8787";
const claims = await (await fetch(`${base}/enclave/dev/attestation`)).json();

// This is the same function the app uses on real MAA claims.
const pem = extractPublicKeyFromJwtClaims(claims);
const live = (await (await fetch(`${base}/enclave/public-key`)).json()).public_key_pem;

console.log("claim -> PEM matches enclave key :", pem.trim() === live.trim());
const wrapped = arrayBufferToBase64(
	await encryptWithRSA(generateAesKey(), await importRSAPublicKey(pem))
);
console.log("RSA-OAEP wrap succeeded          :", wrapped.length > 300);

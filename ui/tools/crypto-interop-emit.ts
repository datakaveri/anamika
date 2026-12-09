/**
 * Emits test vectors produced by the REAL browser crypto helpers, for the Python
 * enclave reference to verify.
 *
 * This is the whole point of Phase 1: prove the two sides agree byte-for-byte
 * before either the middleware or the enclave exists. Nonce derivation, AAD
 * encoding and endianness mismatches are exactly the bugs that are invisible in
 * code review and painful to diagnose during live integration.
 *
 *   bun run tools/crypto-interop-emit.ts > /tmp/vectors.json
 *   python3 tools/crypto_interop_verify.py /tmp/vectors.json
 */

import {
	generateAesKey,
	generateBaseIv,
	importAesGcmKey,
	encryptChunkAesGcm,
	deriveChunkNonce,
	chunkAad,
	chunkDigestRoot,
	sha256Hex,
	arrayBufferToBase64,
} from "../src/utils/cryptoUtils";

function b64(bytes: Uint8Array): string {
	return arrayBufferToBase64(
		bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
	);
}

const CHUNK_SIZE = 4096;
const sessionId = "11111111-2222-3333-4444-555555555555";

// Deliberately not a whole number of chunks — the short tail chunk is where
// off-by-one and padding assumptions surface.
const total = CHUNK_SIZE * 2 + 137;
const payload = new Uint8Array(total);
for (let i = 0; i < total; i++) payload[i] = (i * 31 + 7) & 0xff;

const keyRaw = generateAesKey();
const baseIv = generateBaseIv();
const key = await importAesGcmKey(keyRaw, ["encrypt"], true);

const totalChunks = Math.ceil(total / CHUNK_SIZE);
const chunks: { index: number; ciphertext: string; digest: string; nonce: string; aad: string }[] = [];
const digests: string[] = [];

for (let index = 0; index < totalChunks; index++) {
	const slice = payload.subarray(index * CHUNK_SIZE, Math.min((index + 1) * CHUNK_SIZE, total));
	const digest = await sha256Hex(slice);
	const nonce = deriveChunkNonce(baseIv, index);
	const aad = chunkAad(sessionId, index, totalChunks);
	const ciphertext = await encryptChunkAesGcm(key, nonce, aad, slice);
	digests.push(digest);
	chunks.push({
		index,
		ciphertext: b64(ciphertext),
		digest,
		nonce: b64(nonce),
		aad: new TextDecoder().decode(aad),
	});
}

// Nonce derivation across a byte-carry boundary — the case a naive
// implementation gets wrong.
const carryIv = new Uint8Array(12).fill(0xff);
carryIv[11] = 0xff;

console.log(
	JSON.stringify(
		{
			session_id: sessionId,
			chunk_size: CHUNK_SIZE,
			total_bytes: total,
			total_chunks: totalChunks,
			key: b64(keyRaw),
			base_iv: b64(baseIv),
			payload: b64(payload),
			chunks,
			plaintext_sha256: await chunkDigestRoot(digests),
			nonce_carry_vectors: [0, 1, 255, 256, 65535, 65536].map((i) => ({
				index: i,
				nonce: b64(deriveChunkNonce(carryIv, i)),
			})),
		},
		null,
		2
	)
);

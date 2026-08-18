//Cryptography Utilities


export function generateFernetKey(): Uint8Array {
	return crypto.getRandomValues(new Uint8Array(32));
}

export function base64UrlEncode(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer);
	let binary = '';
	for (let i = 0; i < bytes.byteLength; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary);
}

export async function encryptWithFernet(
	data: ArrayBuffer,
	fernetKeyBytes: Uint8Array
): Promise<string> {
	if (!data || data.byteLength === 0) {
		throw new Error('Data ArrayBuffer is empty or invalid');
	}
	if (!fernetKeyBytes || fernetKeyBytes.length !== 32) {
		throw new Error('Fernet key must be exactly 32 bytes');
	}

	const encryptionKey = fernetKeyBytes.slice(0, 16);  // First 16 bytes
	const signingKey = fernetKeyBytes.slice(16, 32);    // Last 16 bytes

	const aesKey = await crypto.subtle.importKey(
		'raw',
		encryptionKey,
		{ name: 'AES-CBC', length: 128 },
		false,
		['encrypt']
	);

	const hmacKey = await crypto.subtle.importKey(
		'raw',
		signingKey,
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);

	const iv = crypto.getRandomValues(new Uint8Array(16));

	const ciphertext = await crypto.subtle.encrypt(
		{ name: 'AES-CBC', iv: iv },
		aesKey,
		data
	);

	const version = new Uint8Array([0x80]); 
	const timestamp = Math.floor(Date.now() / 1000);
	const timestampBytes = new Uint8Array(8);
	const view = new DataView(timestampBytes.buffer);
	view.setBigUint64(0, BigInt(timestamp), false); 

	const ciphertextBytes = new Uint8Array(ciphertext);
	const basicParts = new Uint8Array(1 + 8 + 16 + ciphertextBytes.length);
	basicParts.set(version, 0);
	basicParts.set(timestampBytes, 1);
	basicParts.set(iv, 9);
	basicParts.set(ciphertextBytes, 25);

	const signature = await crypto.subtle.sign('HMAC', hmacKey, basicParts);
	const signatureBytes = new Uint8Array(signature);

	const fernetToken = new Uint8Array(basicParts.length + 32);
	fernetToken.set(basicParts, 0);
	fernetToken.set(signatureBytes, basicParts.length);

	return base64UrlEncode(fernetToken);
}


export async function importRSAPublicKey(pemKey: string): Promise<CryptoKey> {
	try {
		const pemContents = pemKey
			.replace(/-----BEGIN PUBLIC KEY-----/, '')
			.replace(/-----END PUBLIC KEY-----/, '')
			.replace(/\s/g, '');

		if (!pemContents || pemContents.length === 0) {
			throw new Error('PEM key content is empty after removing headers');
		}

		let binaryDer: string;
		try {
			binaryDer = atob(pemContents);
		} catch (e) {
			throw new Error(`Invalid base64 encoding in PEM key: ${e instanceof Error ? e.message : 'Unknown error'}`);
		}

		if (binaryDer.length === 0) {
			throw new Error('Decoded key data is empty');
		}

		const bytes = new Uint8Array(binaryDer.length);
		for (let i = 0; i < binaryDer.length; i++) {
			bytes[i] = binaryDer.charCodeAt(i);
		}

		try {
			return await crypto.subtle.importKey(
				'spki',
				bytes.buffer,
				{
					name: 'RSA-OAEP',
					hash: 'SHA-256',
				},
				false,
				['encrypt']
			);
		} catch (e) {
			if (e instanceof Error && e.name === 'DataError') {
				throw new Error(`Invalid RSA public key format. The key may be corrupted or not a valid RSA public key. Original error: ${e.message || 'DataError'}`);
			}
			throw e;
		}
	} catch (error) {
		console.error('[importRSAPublicKey] Error details:', {
			message: error instanceof Error ? error.message : 'Unknown error',
			name: error instanceof Error ? error.name : undefined,
			pemKeyLength: pemKey.length,
			hasBeginHeader: pemKey.includes('-----BEGIN PUBLIC KEY-----'),
			hasEndHeader: pemKey.includes('-----END PUBLIC KEY-----'),
		});
		throw error;
	}
}


export async function encryptWithRSA(
	data: BufferSource,
	publicKey: CryptoKey
): Promise<ArrayBuffer> {
	let dataSize: number;
	if (data instanceof ArrayBuffer) {
		dataSize = data.byteLength;
	} else if (ArrayBuffer.isView(data)) {
		dataSize = data.byteLength;
	} else {
		throw new Error('Invalid data type for RSA encryption');
	}
	
	if (dataSize > 190) {
		throw new Error(
			`RSA-OAEP can only encrypt ~190 bytes. Got ${dataSize} bytes.`
		);
	}

	return await crypto.subtle.encrypt(
		{
			name: 'RSA-OAEP',
		},
		publicKey,
		data
	);
}

export function zeroArrayBuffer(buffer: ArrayBuffer): void {
	const view = new Uint8Array(buffer);
	view.fill(0);
}

/* ------------------------------------------------------------------ *
 * AES-256-GCM — bulk data path (direct dataset upload / output download)
 *
 * Deliberately NOT Fernet. Three reasons, in order of importance:
 *   1. Fernet base64url-encodes its output. A 64 MiB chunk would become an
 *      ~89.5M-character JS string (~179 MB as UTF-16), blowing the memory
 *      budget on its own.
 *   2. Fernet has no AAD, so a chunk cannot be bound to its index — chunk
 *      reordering would decrypt cleanly and silently corrupt the dataset.
 *   3. encryptWithFernet() above splits the key halves in the opposite order
 *      to the Fernet spec (spec: first 16 = HMAC key, last 16 = AES key).
 *      It interoperates only because the enclave mirrors the same swap, so it
 *      must not be "fixed" — but it also must not be extended to new payloads.
 *      AES-GCM uses stock primitives on both ends and sidesteps this entirely.
 * ------------------------------------------------------------------ */

/** Fresh 256-bit symmetric key. Caller is responsible for zeroing it. */
export function generateAesKey(): Uint8Array {
	return crypto.getRandomValues(new Uint8Array(32));
}

/** Fresh 96-bit base IV. Per-chunk nonces are derived from it by index. */
export function generateBaseIv(): Uint8Array {
	return crypto.getRandomValues(new Uint8Array(12));
}

export async function importAesGcmKey(
	raw: Uint8Array,
	usages: KeyUsage[],
	extractable = false
): Promise<CryptoKey> {
	if (raw.length !== 32) {
		throw new Error(`AES-256-GCM key must be 32 bytes, got ${raw.length}`);
	}
	return crypto.subtle.importKey(
		'raw',
		raw as unknown as BufferSource,
		{ name: 'AES-GCM' },
		extractable,
		usages
	);
}

/**
 * Nonce for chunk `index` = baseIv interpreted as a big-endian 96-bit integer,
 * plus index (overflow past byte 0 is discarded, i.e. mod 2^96).
 *
 * Must stay byte-identical to the enclave's derivation, which is:
 *   (int.from_bytes(base_iv, "big") + index) % (1 << 96) -> 12 bytes big-endian
 *
 * A per-upload random key plus a unique index means (key, nonce) is never
 * reused, which is the one thing AES-GCM must never do.
 */
export function deriveChunkNonce(baseIv: Uint8Array, index: number): Uint8Array {
	if (baseIv.length !== 12) {
		throw new Error(`base IV must be 12 bytes, got ${baseIv.length}`);
	}
	const nonce = new Uint8Array(baseIv);
	let carry = index >>> 0;
	for (let i = nonce.length - 1; i >= 0 && carry > 0; i--) {
		const sum = nonce[i] + (carry % 256);
		nonce[i] = sum & 0xff;
		carry = Math.floor(carry / 256) + (sum > 0xff ? 1 : 0);
	}
	return nonce;
}

/**
 * AAD binding a chunk to its position and session. Reordering, splicing,
 * dropping, or replaying a chunk from another upload all fail decryption
 * rather than silently corrupting the reassembled file.
 */
export function chunkAad(sessionId: string, index: number, totalChunks: number): Uint8Array {
	return new TextEncoder().encode(`${sessionId}:${index}:${totalChunks}`);
}

/** Returns ciphertext || 16-byte GCM tag. */
export async function encryptChunkAesGcm(
	key: CryptoKey,
	nonce: Uint8Array,
	aad: Uint8Array,
	plaintext: BufferSource
): Promise<Uint8Array> {
	const ct = await crypto.subtle.encrypt(
		{
			name: 'AES-GCM',
			iv: nonce as unknown as BufferSource,
			additionalData: aad as unknown as BufferSource,
			tagLength: 128,
		},
		key,
		plaintext
	);
	return new Uint8Array(ct);
}

/** Input is ciphertext || 16-byte GCM tag. Throws if authentication fails. */
export async function decryptChunkAesGcm(
	key: CryptoKey,
	nonce: Uint8Array,
	aad: Uint8Array,
	ciphertextWithTag: BufferSource
): Promise<Uint8Array> {
	const pt = await crypto.subtle.decrypt(
		{
			name: 'AES-GCM',
			iv: nonce as unknown as BufferSource,
			additionalData: aad as unknown as BufferSource,
			tagLength: 128,
		},
		key,
		ciphertextWithTag
	);
	return new Uint8Array(pt);
}

export async function sha256Hex(data: BufferSource): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', data);
	return bytesToHex(new Uint8Array(digest));
}

export function bytesToHex(bytes: Uint8Array): string {
	let out = '';
	for (let i = 0; i < bytes.length; i++) {
		out += bytes[i].toString(16).padStart(2, '0');
	}
	return out;
}

export function hexToBytes(hex: string): Uint8Array {
	if (hex.length % 2 !== 0) {
		throw new Error('hex string must have an even length');
	}
	const out = new Uint8Array(hex.length / 2);
	for (let i = 0; i < out.length; i++) {
		out[i] = parseInt(hex.substr(i * 2, 2), 16);
	}
	return out;
}

export function base64ToBytes(b64: string): Uint8Array {
	const binary = atob(b64);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		out[i] = binary.charCodeAt(i);
	}
	return out;
}

/**
 * Root commitment over the whole plaintext: SHA-256 of the concatenated raw
 * per-chunk digests, in index order.
 *
 * Done this way rather than hashing the file directly because WebCrypto has no
 * streaming digest — a whole-file SHA-256 would need a second full read of the
 * file purely to hash it. This lets the digests fall out of the single
 * encryption pass we already make.
 */
export async function chunkDigestRoot(chunkDigestsHex: string[]): Promise<string> {
	const concat = new Uint8Array(chunkDigestsHex.length * 32);
	chunkDigestsHex.forEach((hex, i) => concat.set(hexToBytes(hex), i * 32));
	return sha256Hex(concat);
}

/** SHA-256 of an RSA public key PEM's DER body — identifies which enclave key was used. */
export async function teePublicKeyFingerprint(pemKey: string): Promise<string> {
	const body = pemKey
		.replace(/-----BEGIN PUBLIC KEY-----/, '')
		.replace(/-----END PUBLIC KEY-----/, '')
		.replace(/\s/g, '');
	return sha256Hex(base64ToBytes(body) as unknown as BufferSource);
}


export function extractPublicKeyFromJwtClaims(claims: Record<string, any>): string {
	try {
		const runtime = claims['x-ms-runtime'];
		if (!runtime || typeof runtime !== 'object') {
			throw new Error('x-ms-runtime claim not found or invalid');
		}

		const clientPayload = runtime['client-payload'];
		if (!clientPayload || typeof clientPayload !== 'object') {
			throw new Error('client-payload not found or invalid in x-ms-runtime');
		}

		const base64PublicKey = clientPayload['public key'];
		if (!base64PublicKey || typeof base64PublicKey !== 'string') {
			throw new Error('public key not found or invalid in client-payload');
		}

		// Decode base64 to get the PEM key
		let pemKey: string;
		try {
			pemKey = atob(base64PublicKey);
		} catch (e) {
			throw new Error(`Failed to decode base64 public key: ${e instanceof Error ? e.message : 'Unknown error'}`);
		}

		if (!pemKey || pemKey.length === 0) {
			throw new Error('Decoded public key is empty');
		}

		const formattedPemKey = pemKey.match(/.{1,64}/g)?.join('\n') || pemKey;
		
		return `-----BEGIN PUBLIC KEY-----\n${formattedPemKey}\n-----END PUBLIC KEY-----`;
	} catch (error) {
		throw new Error(`Failed to extract public key from JWT claims: ${error instanceof Error ? error.message : 'Unknown error'}`);
	}
}
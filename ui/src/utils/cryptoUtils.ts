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
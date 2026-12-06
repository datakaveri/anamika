/**
 * The Anamika bundle format, version 1, in WebCrypto.
 *
 * Source of truth is contracts/bundle/README.md in the control-plane repo and
 * its vectors.json; bundleCrypto.test.ts reproduces every vector byte for byte.
 * Do not "improve" a string here without changing the contract first: four
 * implementations (browser, CLI, AO, VM images) must agree, and the previous
 * system's worst drifts were exactly a format changed on one side only.
 *
 * Why this is separate from utils/cryptoUtils.ts: that file is the middleware
 * chunk protocol (Fernet + per-chunk derived nonces). The bundle uses random
 * per-object nonces, HKDF-separated keys and a different AAD, so sharing code
 * would only invite the two formats to be confused.
 */

export const MAGIC = new Uint8Array([0x41, 0x4e, 0x41, 0x4d]); // "ANAM"
export const BUNDLE_VERSION = 1;
export const NONCE_LEN = 12;
export const TAG_LEN = 16;
export const HEADER_LEN = MAGIC.length + 1 + NONCE_LEN;

export type KeyLabel = "input" | "manifest" | "output" | "summary";
export const KEY_LABELS: KeyLabel[] = ["input", "manifest", "output", "summary"];

export interface BundleKeys {
	input: CryptoKey;
	manifest: CryptoKey;
	output: CryptoKey;
	summary: CryptoKey;
}

const enc = new TextEncoder();
const bs = (b: Uint8Array): BufferSource => b as unknown as BufferSource;

export function b64encode(bytes: Uint8Array): string {
	let s = "";
	for (let i = 0; i < bytes.length; i += 0x8000) {
		s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(s);
}

export function b64decode(b64: string): Uint8Array {
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

export function hex(bytes: Uint8Array): string {
	return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest("SHA-256", bs(data)));
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
	return hex(await sha256(data));
}

/** 32 fresh random bytes: K_user, or a key being saved in the registry. */
export function generateKeyBytes(): Uint8Array {
	return crypto.getRandomValues(new Uint8Array(32));
}

// ---- HKDF ---------------------------------------------------------------

/**
 * k = HKDF-SHA256(ikm, salt = "", info = "anamika/v1 <label>", 32).
 * An empty salt is RFC 5869's default, which is what the contract specifies.
 */
export async function hkdfBytes(ikm: Uint8Array, info: string): Promise<Uint8Array> {
	const base = await crypto.subtle.importKey("raw", bs(ikm), "HKDF", false, ["deriveBits"]);
	const bits = await crypto.subtle.deriveBits(
		{ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: enc.encode(info) },
		base,
		256
	);
	return new Uint8Array(bits);
}

export const deriveLabelBytes = (kUser: Uint8Array, label: KeyLabel) =>
	hkdfBytes(kUser, `anamika/v1 ${label}`);

/** k_vault = HKDF(vault_key, "", "anamika/v1 vault", 32). */
export const deriveVaultKeyBytes = (vaultKey: Uint8Array) => hkdfBytes(vaultKey, "anamika/v1 vault");

export async function importAesKey(raw: Uint8Array, usages: KeyUsage[] = ["encrypt", "decrypt"]) {
	return crypto.subtle.importKey("raw", bs(raw), "AES-GCM", false, usages);
}

/** The four derived keys as non-extractable handles. K_user itself is never used to encrypt. */
export async function deriveBundleKeys(kUser: Uint8Array): Promise<BundleKeys> {
	const [input, manifest, output, summary] = await Promise.all(
		KEY_LABELS.map(async (l) => importAesKey(await deriveLabelBytes(kUser, l)))
	);
	return { input, manifest, output, summary };
}

// ---- AAD ----------------------------------------------------------------

const pad5 = (n: number) => String(n).padStart(5, "0");

export const aad = {
	manifest: (job: string) => `anamika/v1|${job}|manifest`,
	input: (job: string, n: number, total: number) =>
		`anamika/v1|${job}|input|part-${pad5(n)}|of-${pad5(total)}`,
	measureHistogram: (job: string) => `anamika/v1|${job}|measure|histogram`,
	measureSummary: (job: string) => `anamika/v1|${job}|measure|summary`,
	output: (job: string, n: number, total: number) =>
		`anamika/v1|${job}|apply|output|part-${pad5(n)}|of-${pad5(total)}`,
	applySummary: (job: string) => `anamika/v1|${job}|apply|summary`,
	vault: (vaultId: string, version: number) => `anamika/v1|vault|${vaultId}|v${version}`,
};

export const partName = (n: number) => `part-${pad5(n)}.enc`;

// ---- Seal / open ---------------------------------------------------------

/**
 * Seal one object: "ANAM" || 0x01 || nonce || ciphertext || tag.
 *
 * `_testNonce` exists so the vector test can reproduce the contract's fixed
 * nonces, and for ONE production use: re-sealing an interrupted upload's object
 * with the nonce recorded for it (transfer/uploadProgress.ts), where key, AAD and
 * plaintext are identical so the output is byte-identical. Passing a nonce for
 * different plaintext under the same key breaks AES-GCM completely.
 */
export async function sealObject(
	key: CryptoKey,
	aadString: string,
	plaintext: Uint8Array,
	_testNonce?: Uint8Array
): Promise<Uint8Array> {
	const nonce = _testNonce ?? crypto.getRandomValues(new Uint8Array(NONCE_LEN));
	if (nonce.length !== NONCE_LEN) throw new Error("nonce must be 12 bytes");
	const ct = new Uint8Array(
		await crypto.subtle.encrypt(
			{ name: "AES-GCM", iv: bs(nonce), additionalData: bs(enc.encode(aadString)), tagLength: 128 },
			key,
			bs(plaintext)
		)
	);
	const out = new Uint8Array(HEADER_LEN + ct.length);
	out.set(MAGIC, 0);
	out[4] = BUNDLE_VERSION;
	out.set(nonce, 5);
	out.set(ct, HEADER_LEN);
	return out;
}

export class BundleFormatError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "BundleFormatError";
	}
}

/** Open one object. Refuses wrong magic, an unknown version, a short object, a wrong AAD or a flipped bit. */
export async function openObject(
	key: CryptoKey,
	aadString: string,
	object: Uint8Array
): Promise<Uint8Array> {
	if (object.length < HEADER_LEN + TAG_LEN) throw new BundleFormatError("object too short");
	for (let i = 0; i < MAGIC.length; i++) {
		if (object[i] !== MAGIC[i]) throw new BundleFormatError("bad magic");
	}
	if (object[4] !== BUNDLE_VERSION) {
		throw new BundleFormatError(`unsupported bundle version ${object[4]}`);
	}
	const nonce = object.subarray(5, HEADER_LEN);
	try {
		return new Uint8Array(
			await crypto.subtle.decrypt(
				{ name: "AES-GCM", iv: bs(nonce), additionalData: bs(enc.encode(aadString)), tagLength: 128 },
				key,
				bs(object.subarray(HEADER_LEN))
			)
		);
	} catch {
		// WebCrypto reports nothing useful; say what it means for the user.
		throw new BundleFormatError("authentication failed (wrong key, wrong position, or tampered)");
	}
}

// ---- RSA-OAEP wrap -------------------------------------------------------

/** OAEP labels. The label stops a wrapped key being replayed to another job or registry request. */
export const wrapLabel = {
	job: (jobId: string) => jobId,
	registry: (requestId: string) => `anamika/v1|registry|${requestId}`,
};

export function pemToDer(pem: string): Uint8Array {
	return b64decode(
		pem.replace(/-----BEGIN [A-Z ]+-----/, "").replace(/-----END [A-Z ]+-----/, "").replace(/\s/g, "")
	);
}

export async function importOaepPublicKey(spkiDer: Uint8Array): Promise<CryptoKey> {
	return crypto.subtle.importKey("spki", bs(spkiDer), { name: "RSA-OAEP", hash: "SHA-256" }, false, [
		"encrypt",
	]);
}

/** RSA-OAEP (SHA-256 hash and MGF1) with a label; returns base64. */
export async function wrapKey(
	publicKey: CryptoKey,
	keyBytes: Uint8Array,
	label: string
): Promise<string> {
	const ct = await crypto.subtle.encrypt(
		{ name: "RSA-OAEP", label: bs(enc.encode(label)) },
		publicKey,
		bs(keyBytes)
	);
	return b64encode(new Uint8Array(ct));
}

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import vectorsFixture from "./fixtures/vectors.json";
import {
	aad, b64decode, b64encode, BundleFormatError, deriveBundleKeys, deriveLabelBytes,
	deriveVaultKeyBytes, importAesKey, openObject, sealObject, sha256Hex, wrapKey, wrapLabel,
	importOaepPublicKey, pemToDer,
} from "./bundleCrypto";

// The in-repo copy keeps CI independent of the control-plane checkout; when that
// checkout exists, test against IT as well so a contract change is noticed here.
const LIVE = "/home/kailash/Downloads/anamika-compute/anamika-control-plane/contracts/bundle/vectors.json";
const sources: [string, any][] = [["fixture", vectorsFixture]];
if (existsSync(LIVE)) sources.push(["control-plane", JSON.parse(readFileSync(LIVE, "utf8"))]);

describe.each(sources)("bundle vectors (%s)", (_n, V: any) => {
	const kUser = b64decode(V.k_user_b64);
	const job = V.job_id;

	test("HKDF derives the four keys", async () => {
		for (const l of ["input", "manifest", "output", "summary"] as const) {
			expect(b64encode(await deriveLabelBytes(kUser, l))).toBe(V.derived_keys_b64[l]);
		}
	});

	test("AAD builders match the vector strings", () => {
		expect(aad.input(job, 0, 2)).toBe(V.parts[0].aad);
		expect(aad.input(job, 1, 2)).toBe(V.parts[1].aad);
		expect(aad.manifest(job)).toBe(V.manifest.aad);
		expect(aad.output(job, 0, 1)).toBe(V.output_part.aad);
		expect(aad.vault("v-regno", 3)).toBe(V.vault.aad);
		expect(aad.measureHistogram(job)).toBe(V.aad_examples.measure_histogram);
		expect(aad.measureSummary(job)).toBe(V.aad_examples.measure_summary);
		expect(aad.applySummary(job)).toBe(V.aad_examples.apply_summary);
	});

	test("parts, manifest, output and vault reproduce byte for byte and open", async () => {
		const keys = await deriveBundleKeys(kUser);
		const cases: [any, CryptoKey][] = [
			...V.parts.map((p: any): [any, CryptoKey] => [p, keys.input]),
			[V.manifest, keys.manifest],
			[V.output_part, keys.output],
		];
		for (const [c, key] of cases) {
			const pt = b64decode(c.plaintext_b64);
			const obj = await sealObject(key, c.aad, pt, b64decode(c.nonce_b64));
			expect(b64encode(obj)).toBe(c.object_b64);
			if (c.object_sha256) expect(await sha256Hex(obj)).toBe(c.object_sha256);
			if (c.plaintext_sha256) expect(await sha256Hex(pt)).toBe(c.plaintext_sha256);
			expect(b64encode(await openObject(key, c.aad, obj))).toBe(c.plaintext_b64);
		}
		const kVault = await deriveVaultKeyBytes(b64decode(V.vault.vault_master_b64));
		expect(b64encode(kVault)).toBe(V.vault.k_vault_b64);
		const vk = await importAesKey(kVault);
		const vobj = await sealObject(vk, V.vault.aad, b64decode(V.vault.plaintext_b64), b64decode(V.vault.nonce_b64));
		expect(b64encode(vobj)).toBe(V.vault.object_b64);
		expect(b64encode(await openObject(vk, V.vault.aad, vobj))).toBe(V.vault.plaintext_b64);
	});

	test("rejects every tamper case", async () => {
		const keys = await deriveBundleKeys(kUser);
		const p0 = b64decode(V.parts[0].object_b64);
		// swapped position
		await expect(openObject(keys.input, V.tamper_cases.part_0_with_part_1_aad, p0)).rejects.toBeInstanceOf(BundleFormatError);
		await expect(openObject(keys.input, V.parts[0].aad, b64decode(V.tamper_cases.wrong_magic_object_b64))).rejects.toThrow("magic");
		await expect(openObject(keys.input, V.parts[0].aad, b64decode(V.tamper_cases.version_2_object_b64))).rejects.toThrow("version");
		// wrong key role (input part presented as output) and a flipped bit
		await expect(openObject(keys.output, V.parts[0].aad, p0)).rejects.toThrow();
		const flipped = p0.slice();
		flipped[flipped.length - 1] ^= 1;
		await expect(openObject(keys.input, V.parts[0].aad, flipped)).rejects.toThrow();
		await expect(openObject(keys.input, V.parts[0].aad, p0.subarray(0, 20))).rejects.toThrow("short");
	});

	test("RSA-OAEP: wrapped blobs unwrap with their labels; wrong label fails", async () => {
		const der = pemToDer(V.rsa_oaep.private_key_pem);
		const priv = await crypto.subtle.importKey("pkcs8", der as any, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
		const dec = (b64: string, label: string) =>
			crypto.subtle.decrypt({ name: "RSA-OAEP", label: new TextEncoder().encode(label) }, priv, b64decode(b64) as any);
		expect(b64encode(new Uint8Array(await dec(V.rsa_oaep.wrapped_k_user_b64, wrapLabel.job(V.rsa_oaep.job_label))))).toBe(V.k_user_b64);
		expect(b64encode(new Uint8Array(await dec(V.rsa_oaep.wrapped_vault_master_b64, V.rsa_oaep.registry_label)))).toBe(V.vault.vault_master_b64);
		await expect(dec(V.rsa_oaep.wrapped_k_user_b64, "other-job")).rejects.toThrow();
	});
});

test("our own wrap round-trips through the test private key", async () => {
	const V: any = vectorsFixture;
	const priv = await crypto.subtle.importKey("pkcs8", pemToDer(V.rsa_oaep.private_key_pem) as any, { name: "RSA-OAEP", hash: "SHA-256" }, true, ["decrypt"]);
	const jwk = await crypto.subtle.exportKey("jwk", priv);
	const pub = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RSA-OAEP-256" }, { name: "RSA-OAEP", hash: "SHA-256" }, true, ["encrypt"]);
	const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pub));
	const key = new Uint8Array(32).fill(7);
	const wrapped = await wrapKey(await importOaepPublicKey(spki), key, wrapLabel.registry("rid"));
	const back = await crypto.subtle.decrypt({ name: "RSA-OAEP", label: new TextEncoder().encode("anamika/v1|registry|rid") }, priv, b64decode(wrapped) as any);
	expect(new Uint8Array(back)).toEqual(key);
});

test("fresh nonces differ", async () => {
	const keys = await deriveBundleKeys(new Uint8Array(32));
	const a = await sealObject(keys.input, "x", new Uint8Array([1]));
	const b = await sealObject(keys.input, "x", new Uint8Array([1]));
	expect(b64encode(a)).not.toBe(b64encode(b));
});

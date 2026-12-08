/**
 * Runs the UI's own TypeScript on inputs chosen by test_anamika_batch.py and
 * prints what it produced, so the Python port can be compared against the real
 * thing rather than against a reading of it.
 *
 *     bun scripts/tests/ts_vectors.ts < request.json
 */
import {
	deriveChunkNonce,
	chunkAad,
	chunkDigestRoot,
	encryptWithFernet,
	encryptWithRSA,
	importRSAPublicKey,
	importAesGcmKey,
	encryptChunkAesGcm,
	teePublicKeyFingerprint,
	extractPublicKeyFromJwtClaims,
	hexToBytes,
	bytesToHex,
	base64ToBytes,
	arrayBufferToBase64,
} from "../../src/utils/cryptoUtils";
import { buildCsvScanSample, previewCsvHead } from "../../src/utils/headPreview";
import { detectAllColumnTypes } from "../../src/utils/detectColumnTypes";
import { convertStringsToNumbers } from "../../src/utils/convertStringsToNumbers";
import { deepMerge } from "../../src/utils/deepMerge";

const req = JSON.parse(await Bun.stdin.text());
const out: Record<string, unknown> = {};

const key = hexToBytes(req.key_hex);
const baseIv = hexToBytes(req.base_iv_hex);

out.nonces = req.indices.map((i: number) => bytesToHex(deriveChunkNonce(baseIv, i)));
out.aads = req.indices.map((i: number) =>
	new TextDecoder().decode(chunkAad(req.job_id, i, req.total_chunks))
);

const gcmKey = await importAesGcmKey(key, ["encrypt"]);
out.gcm_ciphertext_hex = bytesToHex(
	await encryptChunkAesGcm(
		gcmKey,
		deriveChunkNonce(baseIv, req.gcm_index),
		chunkAad(req.job_id, req.gcm_index, req.total_chunks),
		base64ToBytes(req.plaintext_b64)
	)
);
out.digest_root = await chunkDigestRoot(req.digests);

// Fernet is randomised (IV, timestamp), so each side decrypts the other's token.
out.fernet_token = await encryptWithFernet(base64ToBytes(req.plaintext_b64).buffer as ArrayBuffer, key);

async function openUiFernet(token: string, k: Uint8Array): Promise<string> {
	const b64 = token.replace(/-/g, "+").replace(/_/g, "/");
	const raw = base64ToBytes(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
	const signed = raw.slice(0, raw.length - 32);
	const mac = raw.slice(raw.length - 32);
	const hmacKey = await crypto.subtle.importKey("raw", k.slice(16, 32), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
	if (!(await crypto.subtle.verify("HMAC", hmacKey, mac, signed))) throw new Error("HMAC mismatch");
	if (signed[0] !== 0x80) throw new Error("bad version byte");
	const aesKey = await crypto.subtle.importKey("raw", k.slice(0, 16), { name: "AES-CBC" }, false, ["decrypt"]);
	const pt = await crypto.subtle.decrypt({ name: "AES-CBC", iv: signed.slice(9, 25) }, aesKey, signed.slice(25));
	return arrayBufferToBase64(pt);
}
out.python_fernet_plaintext_b64 = await openUiFernet(req.python_fernet_token, key);

const rsa = await importRSAPublicKey(req.rsa_public_pem);
out.rsa_wrapped_b64 = arrayBufferToBase64(await encryptWithRSA(key, rsa));
out.fingerprint = await teePublicKeyFingerprint(req.rsa_public_pem);
out.extracted_pem = extractPublicKeyFromJwtClaims(req.claims);

out.converted_json = JSON.stringify(convertStringsToNumbers(req.convert_input));
out.merged_json = JSON.stringify(deepMerge(req.merge_target, req.merge_source));

out.csv = [];
for (const path of req.csv_paths as string[]) {
	const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
	const name = path.split("/").pop()!;
	const file = new File([bytes], name, { type: "text/csv" });
	const sample = await buildCsvScanSample(file, req.scan.max_bytes, req.scan.max_rows, req.scan.probe_bytes);
	const sampleBytes = new Uint8Array(await sample.file.arrayBuffer());
	const preview = await previewCsvHead(file, req.preview.bytes, req.preview.rows);
	(out.csv as unknown[]).push({
		path,
		sample_sampled: sample.sampled,
		sample_sha256: bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", sampleBytes))),
		sample_len: sampleBytes.length,
		sample_rows: sample.sampledRows,
		sample_estimated_total: sample.estimatedTotalRows,
		preview_columns: preview.columns,
		preview_rows_json: JSON.stringify(preview.rows),
		column_types: detectAllColumnTypes(preview.rows),
	});
}

console.log(JSON.stringify(out));

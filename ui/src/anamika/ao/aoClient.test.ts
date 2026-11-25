import { beforeAll, describe, expect, test } from "bun:test";
import { AoClient, AoError } from "./aoClient";
import { AttestationError, newNonce, verifyAoAttestation, type AoAttestation, type MaaVerifier } from "./attestation";
import { b64decode, b64encode } from "../bundle/bundleCrypto";

let priv: CryptoKey, spki: Uint8Array, fp: string;
const pem = (der: Uint8Array) => `-----BEGIN PUBLIC KEY-----\n${b64encode(der).match(/.{1,64}/g)!.join("\n")}\n-----END PUBLIC KEY-----\n`;

beforeAll(async () => {
	const kp = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
	priv = kp.privateKey;
	spki = new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey));
	fp = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", spki as any)), (b) => b.toString(16).padStart(2, "0")).join("");
});

// Contract: client-payload = { nonce, "public key": base64(ascii base64(DER)) }.
const claimsFor = (der: Uint8Array, nonce: string | undefined, extra: Record<string, any> = {}) => ({
	"x-ms-runtime": { "client-payload": { "public key": btoa(b64encode(der)), ...(nonce === undefined ? {} : { nonce }), ...extra } },
});
const okVerifier = (claims: any): MaaVerifier => async () => ({ verified: true, claims, codeIdentityVerified: false });
const att = (nonce: string, o: Partial<AoAttestation> = {}): AoAttestation => ({
	attestation_version: 1, maa_jwt: "a.b.c", public_key: pem(spki), key_fingerprint: fp,
	issued_at: "2026-01-01T00:00:00Z", expires_at: "2999-01-01T00:00:00Z", role: "ao", nonce_echo: nonce, ...o,
});

describe("verifyAoAttestation", () => {
	test("takes the key from inside the token", async () => {
		const n = newNonce();
		const v = await verifyAoAttestation(att(n), n, okVerifier(claimsFor(spki, n)));
		expect(v.fingerprint).toBe(fp);
			});
	test("refuses on every kind of failure", async () => {
		const n = newNonce();
		const good = okVerifier(claimsFor(spki, n));
		const other = new Uint8Array(spki); other[40] ^= 1; // a different key inside the token
		const cases: [string, AoAttestation, MaaVerifier][] = [
			["nonce not echoed", att(n, { nonce_echo: "other" }), good],
			["no echo", att(n, { nonce_echo: null }), good],
			["expired", att(n, { expires_at: "2000-01-01T00:00:00Z" }), good],
			["wrong role", att(n, { role: "coordinator" }), good],
			["bad version", att(n, { attestation_version: 2 }), good],
			["fingerprint mismatch", att(n, { key_fingerprint: "0".repeat(64) }), good],
			["body key differs from token key", att(n), okVerifier(claimsFor(other, n))],
			["token verification throws", att(n), async () => { throw new Error("debuggable"); }],
			["token not verified", att(n), async () => ({ verified: false, claims: claimsFor(spki, n), codeIdentityVerified: false })],
			["no key claim", att(n), okVerifier({})],
			["token nonce differs", att(n), okVerifier(claimsFor(spki, "zzz"))],
			["token has no nonce", att(n), okVerifier(claimsFor(spki, undefined))],
		];
		for (const [name, a, v] of cases) {
			await expect(verifyAoAttestation(a, n, v), name).rejects.toBeInstanceOf(AttestationError);
		}
	});
});

function fakeAo(opts: { fail412Once?: boolean; badAttestation?: boolean } = {}) {
	const calls: { method: string; path: string; body?: any }[] = [];
	let lastNonce = "";
	let n412 = opts.fail412Once ? 1 : 0;
	const impl = (async (url: string, init: any) => {
		const u = new URL(url);
		const body = init.body ? JSON.parse(init.body) : undefined;
		calls.push({ method: init.method, path: u.pathname, body });
		const json = (o: any, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
		if (u.pathname === "/attestation") {
			lastNonce = currentNonce = u.searchParams.get("nonce")!;
			return json(att(opts.badAttestation ? "nope" : lastNonce));
		}
		if (u.pathname.endsWith("/key") && n412-- > 0) return json({ code: "KEY_ROTATED", message: "rotated" }, 412);
		if (u.pathname === "/keys" && init.method === "POST") return json({ key_id: "k1", name: body.name, kind: body.kind, created_at: "now" }, 201);
		if (u.pathname.endsWith("/key")) return new Response(null, { status: 204 });
		if (u.pathname === "/jobs/x/uploaded") return new Response("{}", { status: 202 });
		if (u.pathname === "/jobs/missing") return json({ code: "NOT_FOUND", message: "no such job" }, 404);
		return json([]);
	}) as unknown as typeof fetch;
	return { calls, impl };
}
let currentNonce = "";
const client = (impl: typeof fetch) => new AoClient({
	baseUrl: "https://ao.test", getToken: () => "tok", fetchImpl: impl,
	verifier: async () => ({ verified: true, claims: claimsFor(spki, currentNonce), codeIdentityVerified: false }),
});

describe("AoClient", () => {
	test("sendJobKey wraps K_user to the token key with the job id as label", async () => {
		const { calls, impl } = fakeAo();
		const k = crypto.getRandomValues(new Uint8Array(32));
		await client(impl).sendJobKey("job-1", k);
		const post = calls.find((c) => c.path === "/jobs/job-1/key")!;
		expect(post.body.ao_key_fingerprint).toBe(fp);
		const back = await crypto.subtle.decrypt({ name: "RSA-OAEP", label: new TextEncoder().encode("job-1") }, priv, b64decode(post.body.wrapped_key) as any);
		expect(new Uint8Array(back)).toEqual(k);
	});
	test("a 412 re-attests once and wraps again", async () => {
		const { calls, impl } = fakeAo({ fail412Once: true });
		await client(impl).sendJobKey("job-1", new Uint8Array(32));
		expect(calls.filter((c) => c.path === "/attestation").length).toBe(2);
		expect(calls.filter((c) => c.path === "/jobs/job-1/key").length).toBe(2);
	});
	test("a failed attestation sends no key", async () => {
		const { calls, impl } = fakeAo({ badAttestation: true });
		await expect(client(impl).sendJobKey("job-1", new Uint8Array(32))).rejects.toBeInstanceOf(AttestationError);
		expect(calls.some((c) => c.path.endsWith("/key"))).toBe(false);
	});
	test("saveKey sends a wrapped random key under the registry label and returns metadata only", async () => {
		const { calls, impl } = fakeAo();
		const r = await client(impl).saveKey({ name: "regno salt", kind: "hmac_salt", columnHint: "regno" });
		expect(r.key_id).toBe("k1");
		expect(JSON.stringify(r)).not.toContain("wrapped");
		const post = calls.find((c) => c.path === "/keys")!;
		const label = `anamika/v1|registry|${post.body.request_id}`;
		const back = await crypto.subtle.decrypt({ name: "RSA-OAEP", label: new TextEncoder().encode(label) }, priv, b64decode(post.body.wrapped_key) as any);
		expect(back.byteLength).toBe(32);
	});
	test("errors carry the AO's code; routes send the bearer token; 202 with a body is fine", async () => {
		const { impl } = fakeAo();
		const c = client(impl);
		await expect(c.getJob("missing")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
		await c.uploaded("x", [{ name: "manifest.enc", bytes: 1, sha256: "0".repeat(64) }]);
		const noAuth = new AoClient({ baseUrl: "https://ao.test", getToken: () => null, fetchImpl: impl });
		await expect(noAuth.listKeys()).rejects.toBeInstanceOf(AoError);
	});
});

import { describe, expect, test } from "bun:test";
import { submitJob } from "./jobFlow";
import { planBundle } from "./prep/bundlePrep";
import { AttestationError } from "./ao/attestation";

async function setup() {
	const input = { kind: "rows" as const, sourceFormat: "csv" as const, tables: [{ name: "t", blob: new Blob(["a,b\n1,2\n3,4\n"]) }] };
	return { input, plan: await planBundle(input) };
}

function fakeAo(opts: { failAttest?: boolean } = {}) {
	const log: string[] = [];
	const seen: any = {};
	return {
		log, seen,
		ao: {
			createJob: async (r: any) => { log.push("create"); seen.request = r; return { job_id: "job-abc123", state: "CREATED", confidential: true, upload_url: "https://b/c/staging/job-abc123/?sig=1" }; },
			sendJobKey: async () => { log.push("key"); if (opts.failAttest) throw new AttestationError("no"); return {} as any; },
			uploaded: async (_id: string, o: any) => { log.push("uploaded"); seen.objects = o; },
			saveKey: async (p: any) => { log.push("saveKey"); seen.saved = p; return { key_id: "kid-new", ...(p.kind === "vault_key" ? { vault_id: "vid-new" } : {}), name: p.name, kind: p.kind, created_at: "" }; },
		} as any,
	};
}

describe("submitJob", () => {
	test("order: create, key, upload, confirm; request has no names or config", async () => {
		const { input, plan } = await setup();
		const f = fakeAo();
		const r = await submitJob({
			ao: f.ao, input, plan, application: "kanon", config: { secret_config: "x" },
			upload: async () => { f.log.push("upload"); return [{ name: "manifest.enc", bytes: 1, sha256: "0".repeat(64) }]; },
		});
		expect(f.log).toEqual(["create", "key", "upload", "uploaded"]);
		expect(JSON.stringify(f.seen.request)).not.toContain("secret_config");
		expect(JSON.stringify(f.seen.request)).not.toContain('"a"'); // no column names
		expect(f.seen.request.source).toMatchObject({ kind: "upload", part_count: plan.partCount, row_count: 2 });
		expect(r.manifest.job_id).toBe("job-abc123");
		expect(r.manifest.config).toEqual({ secret_config: "x" });
	});
	test("no upload happens if attestation fails", async () => {
		const { input, plan } = await setup();
		const f = fakeAo({ failAttest: true });
		let uploaded = false;
		await expect(submitJob({ ao: f.ao, input, plan, application: "kanon", config: {}, upload: async () => { uploaded = true; return []; } })).rejects.toBeInstanceOf(AttestationError);
		expect(uploaded).toBe(false);
	});
	test("saved and save-new keys get slots in both the request and the manifest", async () => {
		const { input, plan } = await setup();
		const f = fakeAo();
		const r = await submitJob({
			ao: f.ao, input, plan, application: "kanon", config: {},
			columnKeys: [
				{ column: "a", kind: "hmac_salt", mode: "job" },
				{ column: "b", kind: "hmac_salt", mode: "saved", keyId: "kid-1" },
				{ column: "c", table: "t", kind: "aes_key", mode: "save-new", name: "my key" },
			],
			upload: async () => [],
		});
		expect(f.seen.request.keys).toEqual([{ slot: "key-00", key_id: "kid-1" }, { slot: "key-01", key_id: "kid-new" }]);
		expect(r.manifest.keys).toEqual([{ slot: "key-00", column: "b", kind: "hmac_salt" }, { slot: "key-01", column: "c", kind: "aes_key", table: "t" }]);
		expect(f.seen.saved).toMatchObject({ name: "my key", columnHint: "c" });
	});
	test("a saved tokenisation key is a saved vault: vaults entry (write), vault_writes, no keys entry; a job-only one leaves no trace", async () => {
		const { input, plan } = await setup();
		const f = fakeAo();
		const r = await submitJob({
			ao: f.ao, input, plan, application: "kanon", config: {},
			columnKeys: [
				{ column: "phone", kind: "vault_key", mode: "job" },
				{ column: "email", table: "t", kind: "vault_key", mode: "save-new", name: "email vault" },
				{ column: "regno", kind: "hmac_salt", mode: "saved", keyId: "kid-1" },
			],
			upload: async () => [],
		});
		expect(f.seen.saved).toMatchObject({ kind: "vault_key", columnHint: "email" });
		expect(f.seen.request.keys).toEqual([{ slot: "key-00", key_id: "kid-new" }, { slot: "key-01", key_id: "kid-1" }]);
		expect(f.seen.request.vault_writes).toEqual(["vid-new"]); // the vault id, not the key id
		expect(r.manifest.vaults).toEqual([{ slot: "key-00", vault_id: "vid-new", base_version: 0, column: "email", table: "t", mode: "write" }]);
		expect(r.manifest.keys).toEqual([{ slot: "key-01", column: "regno", kind: "hmac_salt" }]);
	});
	test("only job-mode tokenisation: no vaults at all", async () => {
		const { input, plan } = await setup();
		const f = fakeAo();
		const r = await submitJob({ ao: f.ao, input, plan, application: "kanon", config: {}, columnKeys: [{ column: "phone", kind: "vault_key", mode: "job" }], upload: async () => [] });
		expect(r.manifest.vaults).toEqual([]);
		expect(f.seen.request.vault_writes).toBeUndefined();
	});
	test("a reused saved vault: vault_id from the registry, base_version from GET /vaults, key_id only in keys", async () => {
		const { input, plan } = await setup();
		const f = fakeAo();
		(f.ao as any).listVaults = async () => [{ vault_id: "vid-9", name: "v", column_hint: "c", version: 4 }];
		const r = await submitJob({ ao: f.ao as any, input, plan, application: "kanon", config: {}, columnKeys: [{ column: "phone", kind: "vault_key", mode: "saved", keyId: "kid-9", vaultId: "vid-9" }], upload: async () => [] });
		expect(f.seen.request.keys).toEqual([{ slot: "key-00", key_id: "kid-9" }]);
		expect(f.seen.request.vault_writes).toEqual(["vid-9"]);
		expect(r.manifest.vaults).toEqual([{ slot: "key-00", vault_id: "vid-9", base_version: 4, column: "phone", mode: "write" }]);
		expect(f.seen.request.vault_reads).toBeUndefined();
	});
	test("a vault the job only reads (reversal) is named in vault_reads, not vault_writes", async () => {
		const { input, plan } = await setup();
		const f = fakeAo();
		await submitJob({
			ao: f.ao, input, plan, application: "detokenize", config: { detokenize: { column: "phone" } },
			vaults: [{ slot: "key-00", vault_id: "vid-7", column: "phone", mode: "read", base_version: 2 }],
			upload: async () => [],
		});
		expect(f.seen.request.vault_reads).toEqual(["vid-7"]);
		expect(f.seen.request.vault_writes).toBeUndefined();
	});
});

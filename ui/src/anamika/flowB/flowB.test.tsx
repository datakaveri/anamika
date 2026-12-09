// @ts-nocheck
import { describe, expect, test } from "bun:test";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { blobUriProblem, buildFlowBRequest, flowBProblems, jobIdProblem, keyRefProblem, keyRefShape, keyRefWarning, parseKeyFile, suggestJobId } from "./flowB";
import { MemoryRouter } from "react-router-dom";
import FlowBPage from "./FlowBPage";
import { b64encode } from "../bundle/bundleCrypto";

const KEY_URL = "https://owner-kv.vault.azure.net/keys/patients-2026-11/3c1f0000000000000000000000000000";
const SECRET_URL = "https://owner-kv.vault.azure.net/secrets/k-user/3c1f0a9d";

describe("flow B rules", () => {
	test("job id uses the contract's pattern and a suggestion always satisfies it", () => {
		expect(jobIdProblem("a3f9c2d17e04")).toBeNull();
		for (const bad of ["short", "UPPERCASE1", "has/slash1", "x".repeat(65), "under_score"]) expect(jobIdProblem(bad)).not.toBeNull();
		for (let i = 0; i < 50; i++) expect(jobIdProblem(suggestJobId())).toBeNull();
	});
	test("key reference shapes: key (SKR) vs secret, anything else refused", () => {
		expect(keyRefShape(KEY_URL)).toBe("key");
		expect(keyRefShape(SECRET_URL)).toBe("secret");
		expect(keyRefShape("https://kv.vault.azure.net/secrets/k-user")).toBe("secret");
		for (const bad of ["", "http://kv/keys/a/b", "https://kv/certificates/a/b", "https://kv/keys", "https://kv/secrets/a/b?x=1", "not a url"]) {
			expect(keyRefProblem(bad)).not.toBeNull();
		}
		expect(keyRefWarning("https://kv.vault.azure.net/secrets/k-user")).toContain("no version");
		expect(keyRefWarning(SECRET_URL)).toBeNull();
		expect(keyRefWarning(KEY_URL)).toBeNull();
	});
	test("locations must be abfss:// or https://", () => {
		expect(blobUriProblem("abfss://patients@owneraccount.dfs.core.windows.net/2026-11/")).toBeNull();
		expect(blobUriProblem("https://owner.blob.core.windows.net/patients/2026-11/")).toBeNull();
		expect(blobUriProblem("http://owner.blob.core.windows.net/x")).not.toBeNull();
		expect(blobUriProblem("s3://bucket/x")).not.toBeNull();
	});
	test("the request matches the contract examples: chosen id, blob source, optional credential and output", () => {
		const base = { application: "kanon", jobId: " a3f9c2d17e04 ", uri: "abfss://patients@owneraccount.dfs.core.windows.net/2026-11/", keyRef: KEY_URL, dataType: "csv" };
		expect(buildFlowBRequest({ ...base, outputUri: "abfss://patients@owneraccount.dfs.core.windows.net/2026-11-anon/" })).toEqual({
			request_version: 1, application: "kanon", data_type: "csv", job_id: "a3f9c2d17e04", needs_ner: false, explore_k: false,
			source: { kind: "blob", uri: base.uri, key_ref: KEY_URL },
			output: { uri: "abfss://patients@owneraccount.dfs.core.windows.net/2026-11-anon/" },
		});
		const anon = buildFlowBRequest({ application: "kanon", jobId: "p9d2c71e04ab", uri: "https://owner.blob.core.windows.net/patients/2026-11/", keyRef: SECRET_URL, credentialRef: "  " });
		expect("credential_ref" in anon.source).toBe(false); // absent means publicly readable
		expect(anon.output).toBeUndefined();
		expect(buildFlowBRequest({ ...base, credentialRef: "owner-sas" }).source.credential_ref).toBe("owner-sas");
		expect(flowBProblems({ ...base, jobId: "bad" }).map((p) => p.field)).toEqual(["jobId"]);
	});
	test("key file: raw 32 bytes, base64 (with newline), and nothing else", () => {
		const k = new Uint8Array(32).map((_, i) => i * 3);
		expect([...parseKeyFile(k)]).toEqual([...k]);
		expect([...parseKeyFile(new TextEncoder().encode(b64encode(k) + "\n"))]).toEqual([...k]);
		expect(() => parseKeyFile(new Uint8Array(31))).toThrow("not a K_user");
		expect(() => parseKeyFile(new TextEncoder().encode("hello world, this is not a key"))).toThrow("not a K_user");
		const copy = parseKeyFile(k); copy[0] ^= 1; expect(k[0]).toBe(0); // a copy, so zeroing it later cannot touch the input
	});
});

describe("flow B page", () => {
	const mount = (ao) => render(<MemoryRouter><FlowBPage ao={ao} apps={["kanon", "dp"]} /></MemoryRouter>);
	const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

	test("explains the id and the two key shapes, and does not call the AO while a field is invalid", () => {
		cleanup();
		let called = 0;
		mount({ createJob: async () => { called++; return { job_id: "x" }; }, getJob: async () => ({}) });
		expect(screen.getByText(/anamika-bundle pack --job/)).toBeInTheDocument();
		expect(screen.getByText(/Secure Key Release/)).toBeInTheDocument();
		fill("Job id", "BAD");
		fireEvent.click(screen.getByText("Submit job"));
		expect(screen.getByText(/6 to 64 characters/)).toBeInTheDocument();
		expect(called).toBe(0);
	});

	test("a valid form submits one blob job request and shows its status", async () => {
		cleanup();
		const seen = [];
		const job = { job_id: "a3f9c2d17e04", application: "kanon", state: "PLANNING", confidential: true, created_at: "" };
		mount({ createJob: async (r) => { seen.push(r); return { job_id: job.job_id, state: "CREATED", confidential: true }; }, getJob: async () => job });
		fill("Job id", "a3f9c2d17e04");
		fill("Source location", "https://owner.blob.core.windows.net/patients/2026-11/");
		fill("Key reference", SECRET_URL);
		fireEvent.click(screen.getByText("Submit job"));
		await waitFor(() => expect(screen.getByText("PLANNING")).toBeInTheDocument());
		expect(seen).toHaveLength(1);
		expect(seen[0]).toMatchObject({ job_id: "a3f9c2d17e04", source: { kind: "blob", key_ref: SECRET_URL } });
		expect(seen[0].source.credential_ref).toBeUndefined();
		expect(screen.getByText("Secret read (identity-bound)")).toBeInTheDocument();
	});

	test("a finished job whose output stays in staging offers the key-file step, not a download yet", async () => {
		cleanup();
		const job = { job_id: "a3f9c2d17e04", application: "kanon", state: "SUCCEEDED", confidential: true, created_at: "" };
		mount({ createJob: async () => ({ job_id: job.job_id, state: "CREATED", confidential: true }), getJob: async () => job });
		fill("Job id", "a3f9c2d17e04");
		fill("Source location", "https://owner.blob.core.windows.net/p/x/");
		fill("Key reference", KEY_URL);
		fireEvent.click(screen.getByText("Submit job"));
		await waitFor(() => expect(screen.getByText("Load key file")).toBeInTheDocument());
		expect(screen.getByText("Download and decrypt").closest("button").disabled).toBe(true);
	});

	test("with an output location the result is reported there and no download is offered", async () => {
		cleanup();
		const job = { job_id: "a3f9c2d17e04", application: "kanon", state: "SUCCEEDED", confidential: true, created_at: "" };
		mount({ createJob: async () => ({ job_id: job.job_id, state: "CREATED", confidential: true }), getJob: async () => job });
		fill("Job id", "a3f9c2d17e04");
		fill("Source location", "https://owner.blob.core.windows.net/p/x/");
		fill("Key reference", KEY_URL);
		fill("Output location", "https://owner.blob.core.windows.net/p/out/");
		fireEvent.click(screen.getByText("Submit job"));
		await waitFor(() => expect(screen.getByText(/was written to/)).toBeInTheDocument());
		expect(screen.queryByText("Download and decrypt")).toBeNull();
	});
});

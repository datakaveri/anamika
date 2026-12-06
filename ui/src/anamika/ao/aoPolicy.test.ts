import { describe, expect, test } from "bun:test";
import { aoAttestationPolicy } from "./aoPolicy";

const VM = "30D9F640-2265-491D-A690-7BBF08FE6977";
const token = (over: Record<string, unknown> = {}, iso: Record<string, unknown> = {}) => ({
	"x-ms-isolation-tee": {
		"x-ms-attestation-type": "sevsnpvm",
		"x-ms-compliance-status": "azure-compliant-cvm",
		"x-ms-sevsnpvm-is-debuggable": false,
		...iso,
	},
	"x-ms-azurevm-vmid": VM,
	...over,
});

describe("aoAttestationPolicy", () => {
	test("accepts the pinned AO VM (case-insensitive) and never claims code identity", () => {
		expect(aoAttestationPolicy(token(), VM.toLowerCase())).toEqual({ codeIdentityVerified: false });
	});
	test("rejects another VM", () => {
		expect(() => aoAttestationPolicy(token({ "x-ms-azurevm-vmid": "00000000-0000-0000-0000-000000000000" }), VM)).toThrow(/not the Anamika AO's VM/);
	});
	test("rejects a token that names no VM", () => {
		expect(() => aoAttestationPolicy(token({ "x-ms-azurevm-vmid": undefined }), VM)).toThrow(/does not name its VM/);
	});
	test("hardware checks still run first: a debuggable VM is refused even with the right id", () => {
		expect(() => aoAttestationPolicy(token({}, { "x-ms-sevsnpvm-is-debuggable": true }), VM)).toThrow(/DEBUGGABLE/);
	});
	test("without a pinned id it still enforces the hardware checks", () => {
		expect(aoAttestationPolicy(token(), "")).toEqual({ codeIdentityVerified: false });
		expect(() => aoAttestationPolicy(token({}, { "x-ms-compliance-status": "none" }), "")).toThrow(/not Azure-compliant/);
	});
});

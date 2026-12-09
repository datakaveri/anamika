import { describe, expect, it } from "bun:test";
import { buildAttestationEvidence } from "./attestationEvidence";

/** Shape taken from a real token served by the deployed middleware. */
const realClaims = {
	iss: "https://sharedeus2.eus2.attest.azure.net",
	secureboot: true,
	"x-ms-attestation-type": "azurevm",
	"x-ms-azurevm-osdistro": "Ubuntu",
	"x-ms-azurevm-osversion-major": 22,
	"x-ms-azurevm-osversion-minor": 4,
	"x-ms-isolation-tee": {
		"x-ms-attestation-type": "sevsnpvm",
		"x-ms-compliance-status": "azure-compliant-cvm",
		"x-ms-sevsnpvm-chip-family": "Milan",
		"x-ms-sevsnpvm-is-debuggable": false,
		"x-ms-sevsnpvm-migration-allowed": false,
		"x-ms-sevsnpvm-launchmeasurement":
			"5b0ce64ad1c1f6375dbda5f760b98526ca1bcf91b8195091afc28e7b024251d68fe32e05af34048d6607678cd23283ff",
	},
};

const rowFor = (claims: any, label: string, opts = { codeIdentityVerified: false }) =>
	buildAttestationEvidence(claims, opts).rows.find((r) => r.label === label);

describe("attestation evidence", () => {
	it("reads the hardware out of the nested isolation-tee claim", () => {
		const row = rowFor(realClaims, "Hardware");
		expect(row?.value).toBe("AMD SEV-SNP (AMD Milan)");
	});

	it("surfaces the issuer from the token, not from configuration", () => {
		const row = rowFor(realClaims, "Attested by");
		expect(row?.value).toBe("https://sharedeus2.eus2.attest.azure.net");
	});

	it("shows the key the data is actually encrypted to", () => {
		const evidence = buildAttestationEvidence(realClaims, {
			fingerprint: "9db23ef9514556cc",
			codeIdentityVerified: false,
		});
		const row = evidence.rows.find((r) => r.label === "Hash of Secure Environment");
		expect(row?.value).toBe("sha256:9db23ef9514556cc");
		expect(row?.mono).toBe(true);
	});

	it("truncates a launch measurement but keeps both ends", () => {
		const row = rowFor(realClaims, "Launch measurement");
		expect(row?.value).toStartWith("5b0ce64ad1c1f6375dbda5f7");
		expect(row?.value).toEndWith("d23283ff");
		expect(row?.value.length).toBeLessThan(64);
	});
});

describe("properties that should alarm the reader", () => {
	it("flags a debuggable enclave and refuses to call the hardware verified", () => {
		const claims = {
			...realClaims,
			"x-ms-isolation-tee": {
				...realClaims["x-ms-isolation-tee"],
				"x-ms-sevsnpvm-is-debuggable": true,
			},
		};
		const evidence = buildAttestationEvidence(claims, { codeIdentityVerified: false });
		expect(evidence.hardwareVerified).toBe(false);

		const row = evidence.rows.find((r) => r.label === "Debuggable");
		expect(row?.warn).toBe(true);
		expect(row?.value).toContain("host can inspect");
	});

	it("treats the string \"true\" as true, since JWT claims are not consistently typed", () => {
		const claims = {
			...realClaims,
			"x-ms-isolation-tee": {
				...realClaims["x-ms-isolation-tee"],
				"x-ms-sevsnpvm-is-debuggable": "true",
			},
		};
		expect(buildAttestationEvidence(claims, { codeIdentityVerified: false }).hardwareVerified).toBe(
			false
		);
	});

	it("flags a migratable VM", () => {
		const claims = {
			...realClaims,
			"x-ms-isolation-tee": {
				...realClaims["x-ms-isolation-tee"],
				"x-ms-sevsnpvm-migration-allowed": true,
			},
		};
		expect(rowFor(claims, "Migration")?.warn).toBe(true);
	});

	it("flags secure boot being absent rather than quietly omitting it", () => {
		const { secureboot, ...withoutSecureBoot } = realClaims;
		const row = rowFor(withoutSecureBoot, "Secure boot");
		expect(row?.warn).toBe(true);
		expect(row?.value).toBe("Not reported");
	});
});

describe("hardware and code identity are separate claims", () => {
	it("does not infer code identity from good hardware", () => {
		const evidence = buildAttestationEvidence(realClaims, { codeIdentityVerified: false });
		expect(evidence.hardwareVerified).toBe(true);
		expect(evidence.codeIdentityVerified).toBe(false);
	});

	it("reports both when reference values are published", () => {
		const evidence = buildAttestationEvidence(realClaims, { codeIdentityVerified: true });
		expect(evidence.hardwareVerified).toBe(true);
		expect(evidence.codeIdentityVerified).toBe(true);
	});
});

describe("degrades rather than throwing", () => {
	it("survives an empty or missing claim set", () => {
		for (const input of [null, undefined, {}]) {
			const evidence = buildAttestationEvidence(input as any, { codeIdentityVerified: false });
			expect(evidence.hardwareVerified).toBe(false);
			expect(evidence.rows.length).toBeGreaterThan(0);
		}
	});

	it("omits rows it has no claim for, rather than printing undefined", () => {
		const evidence = buildAttestationEvidence({}, { codeIdentityVerified: false });
		for (const row of evidence.rows) {
			expect(row.value).not.toContain("undefined");
			expect(row.value.length).toBeGreaterThan(0);
		}
	});
});

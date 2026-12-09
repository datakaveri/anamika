import { getReferenceValues } from "@/store/fetchJWT/thunks/fetchReferenceValuesThunk";

/**
 * Attestation policy validation for the middleware's confidential VM.
 *
 * WHY THIS IS A RELEASE BLOCKER, not a nice-to-have.
 *
 * The middleware now holds the private key the browser wraps its data key to,
 * so it *can* decrypt user data. The previous design was structured so it
 * provably could not. That property was deliberately traded for one where the
 * middleware is trusted BECAUSE IT IS ATTESTED — and this function is the only
 * thing standing behind that trade. Ship without it and the architecture is
 * strictly worse than the one it replaced.
 *
 * Two tiers, on purpose:
 *
 *   Tier 1 (enforced now) — the hardware claims. These prove the token came from
 *   a genuine, Azure-compliant, NON-DEBUGGABLE SEV-SNP confidential VM. A
 *   debuggable VM is the whole game: it lets the host attach to the guest and
 *   read memory, so an attested-but-debuggable machine offers no protection at
 *   all. These are always present in an MAA token, so they always run.
 *
 *   Tier 2 (enforced when published) — launch measurement and PCR15, which pin
 *   WHICH CODE is running. The expected values are not published yet, so this
 *   tier is skipped when the reference endpoint has nothing to offer. Until it
 *   does, tier 1 proves "a real confidential VM", not "our middleware".
 *
 * Tier 2 is written so publishing the values is all that is needed to turn it
 * on — no restructuring here.
 */

/** Claims that must hold for any genuine Azure SEV-SNP confidential VM. */
const REQUIRED_ATTESTATION_TYPE = "sevsnpvm";
const ACCEPTED_COMPLIANCE = ["azure-compliant-cvm", "azure-compliant-uvm"];

export interface PolicyResult {
	/** True when code identity was pinned, not just hardware genuineness. */
	codeIdentityVerified: boolean;
	launchMeasurement?: string;
}

function isolationClaims(claims: any): any {
	const iso = claims?.["x-ms-isolation-tee"];
	if (!iso || typeof iso !== "object") {
		throw new Error(
			"Attestation token has no x-ms-isolation-tee claim — it does not describe a confidential VM."
		);
	}
	return iso;
}

/**
 * Tier 1. Genuine, compliant, non-debuggable SEV-SNP hardware.
 *
 * Note the debuggable check reads a claim MAA emits as a JSON boolean in some
 * versions and the string "false"/"False" in others, so it is normalised rather
 * than compared to `false` directly. Treating the string "false" as truthy here
 * would invert the check and pass exactly the machines it exists to reject.
 */
export const verifyHardwareClaims = (claims: any): void => {
	const iso = isolationClaims(claims);

	const attestationType = String(iso["x-ms-attestation-type"] ?? "").toLowerCase();
	if (attestationType !== REQUIRED_ATTESTATION_TYPE) {
		throw new Error(
			`Not an SEV-SNP enclave: x-ms-attestation-type is "${attestationType || "absent"}".`
		);
	}

	const compliance = String(iso["x-ms-compliance-status"] ?? "").toLowerCase();
	if (!ACCEPTED_COMPLIANCE.includes(compliance)) {
		throw new Error(
			`Attestation is not Azure-compliant: x-ms-compliance-status is "${compliance || "absent"}".`
		);
	}

	const rawDebuggable = iso["x-ms-sevsnpvm-is-debuggable"];
	if (rawDebuggable === undefined || rawDebuggable === null) {
		throw new Error("Attestation token does not state whether the VM is debuggable.");
	}
	const debuggable =
		typeof rawDebuggable === "boolean"
			? rawDebuggable
			: String(rawDebuggable).toLowerCase() === "true";
	if (debuggable) {
		throw new Error(
			"The confidential VM is DEBUGGABLE — the host can read guest memory, so attestation guarantees nothing. Refusing to proceed."
		);
	}
};

/** Tier 2a. Pins the guest firmware + image actually booted. */
const verifyLaunchMeasurement = (claims: any, expected: string): void => {
	const actual = isolationClaims(claims)["x-ms-sevsnpvm-launchmeasurement"];
	if (!actual) {
		throw new Error("Launch measurement missing from the attestation token.");
	}
	if (String(actual).toLowerCase() !== expected.toLowerCase()) {
		throw new Error("Launch measurement mismatch — the VM is not running the expected image.");
	}
};

/** Tier 2b. Top-level Azure VM PCR claims. */
const verifyPCRValues = (claims: any, expected: Record<string, string>): void => {
	const actual = claims["x-ms-azurevm-attested-pcr-values"];
	if (!actual) {
		throw new Error("PCR values missing from the attestation token.");
	}
	for (const [name, want] of Object.entries(expected)) {
		const got = actual[name];
		if (!got) throw new Error(`${name} missing from the attestation token.`);
		if (got !== want) throw new Error(`${name} mismatch.`);
	}
};

/** Tier 2c. PCR15, carried base64-encoded inside the runtime client-payload. */
const verifyPCR15 = (claims: any, expected: string): void => {
	const encoded = claims?.["x-ms-runtime"]?.["client-payload"]?.["tpm_values"];
	if (!encoded) {
		throw new Error("TPM values missing from the attestation token.");
	}
	let tpmValues: Record<string, string>;
	try {
		tpmValues = JSON.parse(atob(encoded));
	} catch {
		throw new Error("Could not parse the TPM values in the attestation token.");
	}
	const actual = tpmValues["15"];
	if (!actual) throw new Error("PCR15 missing from the TPM values.");
	if (actual.toLowerCase() !== expected.toLowerCase()) {
		throw new Error("PCR15 mismatch — the application layer is not what we expect.");
	}
};

export const validateAttestationPolicy = async (claims: any): Promise<PolicyResult> => {
	// Always. No configuration, no environment flag, no way to switch this off:
	// it is what makes the token mean anything.
	verifyHardwareClaims(claims);

	// Tier 2 is best-effort ONLY because the expected values do not exist yet.
	// The moment /enclave/referencevalues serves them, every check below starts
	// enforcing — and a mismatch throws, exactly like tier 1.
	let referenceValues;
	try {
		referenceValues = await getReferenceValues();
	} catch {
		console.warn(
			"[attestation] Hardware verified (genuine, compliant, non-debuggable SEV-SNP), " +
				"but reference values are unavailable, so WHICH CODE is running was not checked. " +
				"This must not ship: publish launch measurement + PCR15."
		);
		return { codeIdentityVerified: false };
	}

	if (!referenceValues?.launch_measurement) {
		console.warn(
			"[attestation] Reference endpoint returned no launch measurement — code identity unverified."
		);
		return { codeIdentityVerified: false };
	}

	verifyLaunchMeasurement(claims, referenceValues.launch_measurement);
	if (referenceValues.pcrs && Object.keys(referenceValues.pcrs).length > 0) {
		verifyPCRValues(claims, referenceValues.pcrs);
	}
	if (referenceValues.pcr15) {
		verifyPCR15(claims, referenceValues.pcr15);
	}

	return {
		codeIdentityVerified: true,
		launchMeasurement: referenceValues.launch_measurement,
	};
};

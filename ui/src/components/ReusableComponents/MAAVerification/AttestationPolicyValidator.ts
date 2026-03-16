// AttestationPolicyValidator.ts

// ======================================================
// move to backend / key vault
// ======================================================
import { getReferenceValues } from "@/store/fetchJWT/thunks/fetchReferenceValuesThunk";


// ======================================================
// Launch Measurement Validation
// (Inside x-ms-isolation-tee)
// ======================================================

const verifyLaunchMeasurement = (claims: any, expectedLaunch: string) => {

	const actual =
		claims?.["x-ms-isolation-tee"]?.[
			"x-ms-sevsnpvm-launchmeasurement"
		];

	if (!actual) {
		console.log("Isolation TEE object:", claims?.["x-ms-isolation-tee"]);
		throw new Error("Launch measurement missing in JWT");
	}

	if (actual.toLowerCase() !== expectedLaunch.toLowerCase()) {
		throw new Error("Launch measurement mismatch");
	}

	console.log("✔ Launch measurement verified");
};

// ======================================================
// PCR Validation
// (Top-level Azure VM claims)
// ======================================================

const verifyPCRValues = (claims: any, expectedPCRs: Record<string,string>) => {
	const actualPCRs =
		claims["x-ms-azurevm-attested-pcr-values"];

	if (!actualPCRs) {
		throw new Error("PCR values missing in JWT");
	}

	Object.entries(expectedPCRs).forEach(
		([pcrName, expected]) => {

			const actual = actualPCRs[pcrName];

			if (!actual) {
				throw new Error(`${pcrName} missing in JWT`);
			}

			// PCR values are Base64 -> direct compare
			if (actual !== expected) {
				throw new Error(`${pcrName} mismatch`);
			}

			console.log(`✔ ${pcrName} verified`);
		}
	);

	console.log("✔ All PCR values verified");
};


// ======================================================
// PCR 15 Validation (Application / Enclave Manager)
// ======================================================

const verifyPCR15 = (claims: any, expectedPCR15: string) => {

	const encodedTPMValues =
		claims?.["x-ms-runtime"]?.["client-payload"]?.["tpm_values"];

	if (!encodedTPMValues) {
		throw new Error("TPM values missing in JWT");
	}

	// Base64 decode
	const decoded = atob(encodedTPMValues);

	let tpmValues;

	try {
		tpmValues = JSON.parse(decoded);
	} catch (err) {
		throw new Error("Failed to parse TPM values");
	}

	const actualPCR15 = tpmValues["15"];

	if (!actualPCR15) {
		throw new Error("PCR15 missing in TPM values");
	}

	if (
		actualPCR15.toLowerCase() !== expectedPCR15.toLowerCase()
	) {
		throw new Error("PCR15 mismatch");
	}

	console.log("✔ PCR15 verified");
};

// ======================================================
// MAIN ENTRY FUNCTION
// ======================================================

export const validateAttestationPolicy = async (claims: any) => {

	console.log("🔍 Starting attestation policy validation...");

	// fetch expected values from middleware / keyvault endpoint
	let referenceValues;

try {
	referenceValues = await getReferenceValues();
} catch (err) {
	console.error("Failed to fetch reference values", err);
	throw new Error("Unable to fetch reference values for attestation verification");
}

if (!referenceValues?.launch_measurement || !referenceValues?.pcrs) {
	throw new Error("Invalid reference values received");
}
	const expectedLaunch = referenceValues.launch_measurement;
	const expectedPCRs = referenceValues.pcrs;
	const expectedPCR15 = referenceValues.pcr15;

	verifyLaunchMeasurement(claims, expectedLaunch);

	verifyPCRValues(claims, expectedPCRs);

	verifyPCR15(claims, expectedPCR15);

	console.log("✔ Attestation policy validation completed");

	return true;
};
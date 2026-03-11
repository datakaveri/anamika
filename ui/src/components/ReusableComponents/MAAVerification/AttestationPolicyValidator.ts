// AttestationPolicyValidator.ts

// ======================================================
// EXPECTED VALUES (TEMP HARDCODED)
// Later -> move to backend / key vault
// ======================================================

const EXPECTED_LAUNCH_MEASUREMENT =
	"6a063be9dd79f6371c842e480f8dc3b5c725961344e57130e88c5adf49e8f7f6c79b75a5eb77fc769959f4aeb2f9401e";

const EXPECTED_PCR_VALUES: Record<string, string> = {
	pcr0: "4VxEeWvqv0arzsfFflkJQgQeR0l+TsJ1cci3Zk9I3O0=",
	pcr1: "/yrK3Bk1v9eIwBA+DnSgtyxQB4ZK1b2WbYCg7YVJC00=",
	pcr2: "PUWM/lXMA+ofRD8VYr7sjfUcdeFKn8+acjShPxmOeWk=",
	pcr3: "PUWM/lXMA+ofRD8VYr7sjfUcdeFKn8+acjShPxmOeWk=",
	pcr4: "vdzuFNob6ffBwhwQuTq+YUinWI184vDzezfhIxGMWf8=",
	pcr5: "g0S1kdLq/Y8aXd9D+ZeXO19e7vdVOhWmgW1hlXM1egQ=",
	pcr6: "k2rbtmxJeT39mWuQHkyo1EHvvwup/Wws9z1jMZdQKnY=",
	pcr7: "fP027I2z7yQIEnp+y3ueh16m//ovBtUgQ3RatE2YQHM=",
};

const EXPECTED_PCR15 =
	"0x4057D295BC5225AE811A4BC83E081A88AE710561487F5FBF12D20884407BB89B";

// ======================================================
// Launch Measurement Validation
// (Inside x-ms-isolation-tee)
// ======================================================

const verifyLaunchMeasurement = (claims: any) => {

	const actual =
		claims?.["x-ms-isolation-tee"]?.[
			"x-ms-sevsnpvm-launchmeasurement"
		];

	if (!actual) {
		console.log("Isolation TEE object:", claims?.["x-ms-isolation-tee"]);
		throw new Error("Launch measurement missing in JWT");
	}

	if (
		actual.toLowerCase() !==
		EXPECTED_LAUNCH_MEASUREMENT.toLowerCase()
	) {
		throw new Error("Launch measurement mismatch");
	}

	console.log("✔ Launch measurement verified");
};

// ======================================================
// PCR Validation
// (Top-level Azure VM claims)
// ======================================================

const verifyPCRValues = (claims: any) => {

	const actualPCRs =
		claims["x-ms-azurevm-attested-pcr-values"];

	if (!actualPCRs) {
		throw new Error("PCR values missing in JWT");
	}

	Object.entries(EXPECTED_PCR_VALUES).forEach(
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

const verifyPCR15 = (claims: any) => {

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
		actualPCR15.toLowerCase() !==
		EXPECTED_PCR15.toLowerCase()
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

	verifyLaunchMeasurement(claims);

	verifyPCRValues(claims);

		verifyPCR15(claims); 

	console.log("✔ Attestation policy validation completed");

	return true;
};
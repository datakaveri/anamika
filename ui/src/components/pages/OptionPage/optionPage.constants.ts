export const anonymisationBlocks = [
	{ id: "suppression", label: "Suppression" },
	{ id: "pseudonymisation", label: "Pseudonymisation" },
	{ id: "masking", label: "Masking" },
	{ id: "hashing", label: "Hashing" },
	{ id: "fpe", label: "Format Preserving Encryption" },
	{ id: "k_anonymisation", label: "K-anonymisation" },
] as const;

export const samples: Record<string, { title: string; content: string }> = {
	left_tee: {
		title: "K-Anon TEE Runtime",
		content:
			"Data processing executes inside isolated memory with attestation verified before key access.",
	},
	right_tee: {
		title: "DP TEE Runtime",
		content:
			"DP query execution runs inside the secure environment with in-memory clipping, noise addition, and strict key-access policy.",
	},
	aggregation: {
		title: "Aggregation Example",
		content:
			"Step 1: Group records by privacy unit (item/user).\nStep 2: Compute the true statistic before noise.\nExample: raw ages [20, 30, 45] -> true mean 31.67",
	},
	sensitivity: {
		title: "Sensitivity + Noise Example",
		content:
			"Step 1: Compute query sensitivity from bounds and privacy level.\nStep 2: Sample Laplace noise using sensitivity/epsilon.\nExample: true mean 31.67 + Laplace noise(-1.73) -> noisy mean 29.94",
	},
	rounding: {
		title: "Rounding / Clipping Example",
		content:
			"Step 1: Round noisy output to expected type.\nStep 2: Clip to configured domain for safe release.\nExample: 29.94 -> 30, then clip to [0, 100]",
	},
	input_blob: {
		title: "Input Blob Example",
		content:
			'synthetic_profiles.csv.enc\n{\n  "rows": 100000,\n  "columns": ["Age", "Gender", "PIN Code", "Disease"]\n}',
	},
	key_vault: {
		title: "Input Key Vault Example",
		content:
			"Managed keys in vault:\n- data_encryption_key\n- key_encryption_key\nAccess: managed identity + secure environment attestation",
	},
	output_key_vault: {
		title: "Output Key Vault Example",
		content: "Output keys received from TEE:\n- output encryption key",
	},
	output_blob: {
		title: "Output Blob Example",
		content: "Output/\n- status\n- query output\n- anonymized dataset",
	},
	suppression: {
		title: "Suppression Example",
		content: "Aadhaar: 3421-XXXX-9087 -> removed column from output",
	},
	pseudonymisation: {
		title: "Pseudonymisation Example",
		content: "user_123456 -> usr_f7a21 (mapping kept securely)",
	},
	masking: {
		title: "Masking Example",
		content: "10-05-2002 -> **-**-2002",
	},
	hashing: {
		title: "Hashing Example",
		content: "abc@example.com -> 7b77f4... (SHA-256 + salt)",
	},
	fpe: {
		title: "FPE Example",
		content: "Card: 4539123412341234 -> 9281745632104567 (same format)",
	},
	k_anonymisation: {
		title: "K-anonymisation Example",
		content: "Age: 34, PIN: 560001 -> Age: 30-40, PIN: 5600** (k=5 group)",
	},
};


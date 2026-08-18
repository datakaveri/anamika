import { ChatResponse, Phase1Result, Phase2Result } from "@/types/privacyAssistantTypes";

export const MOCK_PHASE1: Phase1Result = {
	session_id: "mock-session-demo",
	phase: 1,
	individual_candidates: [
		{
			column: "PatientID",
			action: "suppress",
			reason: "Sequential row-level identifier — uniquely identifies each patient record with no clinical value.",
			confidence: "high",
			category: "direct_identifier",
		},
		{
			column: "Name",
			action: "hashing_with_salt",
			reason: "Full personal name directly identifies the individual; no analytical value in plaintext.",
			confidence: "high",
			category: "direct_identifier",
		},
		{
			column: "SSN",
			action: "suppress",
			reason: "⚠ COLUMN NAME MISMATCH — values are 12-digit Aadhaar numbers, not US Social Security Numbers. Aadhaar is a government-issued biometric ID; its presence requires explicit consent under DPDPA 2023.",
			confidence: "high",
			category: "direct_identifier",
		},
		{
			column: "ZIPCode",
			action: "quasi_numerical",
			reason: "⚠ COLUMN NAME MISMATCH — values are 6-digit Indian pincodes, not 5-digit US ZIP codes. Schema labelling error detected. Generalise to district/region level before sharing.",
			confidence: "high",
			category: "quasi_identifier",
		},
		{
			column: "PhoneNumber",
			action: "encrypt",
			reason: "Direct contact channel linked to an individual; no clinical value in plaintext.",
			confidence: "high",
			category: "contact_info",
		},
		{
			column: "Email",
			action: "encrypt",
			reason: "Unique contact identifier enabling re-contact; format-preserving encryption maintains referential integrity.",
			confidence: "high",
			category: "contact_info",
		},
		{
			column: "DOB",
			action: "masking",
			reason: "Needed to derive patient age for clinical context; mask to year-only (YYYY-**-**) for external sharing.",
			confidence: "medium",
			category: "quasi_identifier",
		},
		{
			column: "BloodGroup",
			action: "quasi_categorical",
			reason: "Clinically essential quasi-identifier; generalise only if combined with other attributes that increase re-identification risk.",
			confidence: "medium",
			category: "quasi_identifier",
		},
		{
			column: "DoctorID",
			action: "quasi_categorical",
			reason: "Provider reference, not a patient identifier; low re-identification risk on its own.",
			confidence: "low",
			category: "quasi_identifier",
		},
		{
			column: "HospitalName",
			action: "quasi_categorical",
			reason: "Combined with ZIPCode could narrow location to a small population; generalise to hospital tier for external use.",
			confidence: "low",
			category: "quasi_identifier",
		},
	],
	composite_candidates: [
		{
			columns: ["ZIPCode", "BloodGroup", "DOB"],
			risk: "Combination narrows to a very small population — geographic location (pincode) + rare blood type + birth year creates a high re-identification fingerprint.",
			suggestion: "Generalise ZIPCode to district level, BloodGroup to broad ABO group, and DOB to birth year only before any external sharing.",
		},
		{
			columns: ["HospitalName", "ZIPCode", "DoctorID"],
			risk: "Together these attributes may uniquely identify a patient's care network, especially in smaller cities or speciality clinics.",
			suggestion: "Generalise HospitalName to hospital tier (Tier-1/Tier-2) and ZIPCode to district. DoctorID can be suppressed if not required for analytics.",
		},
	],
	sensitive_parameters: [
		{
			column: "Diagnosis",
			reason: "Includes mental health conditions (Anxiety, Depression) and PCOD — extra-sensitive categories under DPDPA 2023 and ICMR research ethics. Must never be shared externally in identifiable form.",
			action: "sensitive",
		},
	],
	context_insights: [
		{
			derived_column: "SSN",
			source_column: "AadhaarNumber",
			relationship: "mislabelled",
			explanation: "The column named 'SSN' stores 12-digit Aadhaar numbers. This is a critical schema labelling error — the column should be renamed 'AadhaarNumber' and treated as a national biometric ID, not a US SSN.",
		},
		{
			derived_column: "ZIPCode",
			source_column: "Pincode",
			relationship: "mislabelled",
			explanation: "The column named 'ZIPCode' stores 6-digit Indian pincodes. This indicates a US data schema was applied to Indian data collection. Rename to 'Pincode' and update all downstream consumers.",
		},
	],
	notes: [
		"CRITICAL: Column 'SSN' contains 12-digit Aadhaar numbers — biometric government ID governed by DPDPA 2023. Audit data collection process and verify consent before any downstream processing.",
		"HIGH: Column 'ZIPCode' contains 6-digit Indian pincodes — schema labelling error detected. Rename column and update all schema documentation.",
		"HIGH: Diagnosis includes mental health conditions (Anxiety, Depression, PCOD) — stricter handling required than general medical data under DPDPA 2023 and ICMR ethics.",
	],
};

export const MOCK_PHASE2: Phase2Result = {
	session_id: "mock-session-demo",
	phase: 2,
	suppress: ["PatientID", "Name", "SSN"],
	hashing_with_salt: [],
	encrypt: [
		{ PhoneNumber: { format_preserving: false } },
		{ Email: { format_preserving: true } },
	],
	masking: [{ column: "DOB", masking_char: "*" }],
	tokenization: [],
	charcloak: [],
	quasi_identifiers: {
		categorical: [
			{ column: "BloodGroup" },
			{ column: "DoctorID" },
			{ column: "HospitalName" },
		],
		numerical: [{ column: "ZIPCode", type: "range" }],
	},
	sensitive: ["Diagnosis"],
	conflict_warnings: [
		"Column 'SSN' contains Aadhaar numbers — suppressed. Recommend renaming to 'AadhaarNumber' in source schema.",
		"Column 'ZIPCode' contains Indian pincodes — treated as quasi_numerical. Recommend renaming to 'Pincode' in source schema.",
	],
	derivative_columns: {},
	review_needed: [],
	notes: [
		"PatientID, Name, and SSN (Aadhaar) are suppressed — highest sensitivity direct identifiers.",
		"PhoneNumber and Email are encrypted; Email uses format-preserving encryption to maintain referential integrity.",
		"DOB is masked to year-only to preserve clinical age context while reducing re-identification risk.",
		"Diagnosis (including mental health conditions) is marked sensitive — exclude from any external share.",
	],
	categorical_hierarchies: {
		BloodGroup: {
			"A+": ["A", "*"], "A-": ["A", "*"],
			"B+": ["B", "*"], "B-": ["B", "*"],
			"O+": ["O", "*"], "O-": ["O", "*"],
			"AB+": ["AB", "*"], "AB-": ["AB", "*"],
		},
		HospitalName: {
			Apollo: ["Tier-1", "*"],
			Fortis: ["Tier-1", "*"],
			"Max Healthcare": ["Tier-1", "*"],
			Manipal: ["Tier-2", "*"],
			"*": ["Other", "*"],
		},
		DoctorID: {
			D001: ["Senior", "*"],
			D002: ["Senior", "*"],
			D003: ["Senior", "*"],
			"*": ["Other", "*"],
		},
	},
};

// ── healthcare_standard mock (correct column names) ──────────────────────────
// Columns: PatientID, Name, Age, Gender, AadhaarNumber, PhoneNumber, Email,
//          DateOfBirth, BloodGroup, Diagnosis, MedicationPrescribed, DoctorID,
//          HospitalName, PINCode, InsuranceID

export const MOCK_PHASE1_STANDARD: Phase1Result = {
	session_id: "mock-standard-demo",
	phase: 1,
	individual_candidates: [
		{
			column: "AadhaarNumber",
			action: "suppress",
			reason: "Government-issued biometric national ID regulated under DPDPA 2023. Suppress immediately; its presence requires explicit, purpose-limited consent.",
			confidence: "high",
			category: "direct_identifier",
		},
		{
			column: "Name",
			action: "suppress",
			reason: "Full personal name directly identifies the individual; no analytical value in plaintext.",
			confidence: "high",
			category: "direct_identifier",
		},
		{
			column: "InsuranceID",
			action: "hashing_with_salt",
			reason: "Insurance policy reference number — acts as a unique identifier. Hash with salt to preserve referential integrity without exposing the raw ID.",
			confidence: "high",
			category: "direct_identifier",
		},
		{
			column: "PhoneNumber",
			action: "encrypt",
			reason: "Direct contact channel linked to an individual.",
			confidence: "high",
			category: "contact_info",
		},
		{
			column: "Email",
			action: "encrypt",
			reason: "Unique contact identifier; format-preserving encryption maintains referential integrity.",
			confidence: "high",
			category: "contact_info",
		},
		{
			column: "DateOfBirth",
			action: "masking",
			reason: "Mask to year-only (YYYY-**-**) — preserves clinical age context while reducing re-identification risk.",
			confidence: "medium",
			category: "quasi_identifier",
		},
		{
			column: "Gender",
			action: "quasi_categorical",
			reason: "Low cardinality demographic attribute; safe to generalise.",
			confidence: "medium",
			category: "quasi_identifier",
		},
		{
			column: "BloodGroup",
			action: "quasi_categorical",
			reason: "Clinically essential quasi-identifier; generalise only if combined with other attributes that increase re-identification risk.",
			confidence: "medium",
			category: "quasi_identifier",
		},
		{
			column: "PINCode",
			action: "quasi_numerical",
			reason: "Geographic quasi-identifier — 6-digit Indian pincode narrows location to a sub-district area. Generalise to district/region range before external sharing.",
			confidence: "medium",
			category: "quasi_identifier",
		},
		{
			column: "DoctorID",
			action: "quasi_categorical",
			reason: "Provider reference; low re-identification risk on its own.",
			confidence: "low",
			category: "quasi_identifier",
		},
		{
			column: "HospitalName",
			action: "quasi_categorical",
			reason: "Combined with PINCode could narrow location to a small population; generalise to hospital tier.",
			confidence: "low",
			category: "quasi_identifier",
		},
	],
	composite_candidates: [
		{
			columns: ["PINCode", "BloodGroup", "DateOfBirth"],
			risk: "Geographic location + rare blood type + birth year creates a high re-identification fingerprint.",
			suggestion: "Generalise PINCode to district level, BloodGroup to broad ABO group, and DateOfBirth to birth year only.",
		},
	],
	sensitive_parameters: [
		{
			column: "Diagnosis",
			reason: "Includes mental health conditions and PCOD — extra-sensitive under DPDPA 2023 and ICMR research ethics.",
			action: "sensitive",
		},
		{
			column: "MedicationPrescribed",
			reason: "Reveals underlying diagnosis; linked to sensitive health categories. Treat with the same sensitivity as Diagnosis.",
			action: "sensitive",
		},
	],
	context_insights: [],
	notes: [
		"AadhaarNumber is a biometric national ID regulated under DPDPA 2023 — verify consent before any downstream processing.",
		"Diagnosis and MedicationPrescribed include sensitive health categories — never share externally without DPIA sign-off.",
	],
};

export const MOCK_PHASE2_STANDARD: Phase2Result = {
	session_id: "mock-standard-demo",
	phase: 2,
	suppress: ["PatientID", "Name", "AadhaarNumber"],
	hashing_with_salt: ["InsuranceID"],
	encrypt: [
		{ PhoneNumber: { format_preserving: false } },
		{ Email: { format_preserving: true } },
	],
	masking: [{ column: "DateOfBirth", masking_char: "*" }],
	tokenization: [],
	charcloak: [],
	quasi_identifiers: {
		categorical: [
			{ column: "Gender" },
			{ column: "BloodGroup" },
			{ column: "DoctorID" },
			{ column: "HospitalName" },
		],
		numerical: [{ column: "PINCode", type: "range" }],
	},
	sensitive: ["Diagnosis", "MedicationPrescribed"],
	conflict_warnings: [],
	derivative_columns: {},
	review_needed: [],
	notes: [
		"PatientID, Name, and AadhaarNumber are suppressed — highest sensitivity direct identifiers.",
		"InsuranceID is hashed to preserve referential integrity without exposing the raw policy number.",
		"PhoneNumber and Email are encrypted; Email uses format-preserving encryption.",
		"DateOfBirth is masked to year-only to preserve clinical age context.",
		"Diagnosis and MedicationPrescribed are marked sensitive — exclude from any external share.",
	],
	categorical_hierarchies: {
		Gender: {
			M: ["Male", "*"], Male: ["Male", "*"],
			F: ["Female", "*"], Female: ["Female", "*"],
			Other: ["Other", "*"], "Non-binary": ["Other", "*"], "Prefer not to say": ["Other", "*"],
		},
		BloodGroup: {
			"A+": ["A", "*"], "A-": ["A", "*"],
			"B+": ["B", "*"], "B-": ["B", "*"],
			"O+": ["O", "*"], "O-": ["O", "*"],
			"AB+": ["AB", "*"], "AB-": ["AB", "*"],
		},
		HospitalName: {
			Apollo: ["Tier-1", "*"],
			Fortis: ["Tier-1", "*"],
			"*": ["Other", "*"],
		},
		DoctorID: {
			"*": ["All", "*"],
		},
	},
};

export const MOCK_CHAT: ChatResponse = {
	response:
		"This dataset has two critical schema labelling errors: the column named **SSN** contains 12-digit Aadhaar numbers (not US Social Security Numbers), and **ZIPCode** contains 6-digit Indian pincodes (not US ZIP codes). Both indicate a US data template was applied to Indian patient data. Aadhaar is a government-issued biometric ID regulated under DPDPA 2023 — its presence without explicit consent is a compliance risk. I've recommended suppressing both mislabelled columns and renaming them in the source schema.",
	followups: [
		"What is the most risky column in this dataset?",
		"Why is Aadhaar treated differently from other IDs?",
		"What does format-preserving encryption mean for Email?",
	],
	updates: null,
};

export const MOCK_CHAT_REPLIES: Record<string, ChatResponse> = {
	"What is the most risky column in this dataset?": {
		response:
			"The **SSN** column is the most critical risk — it holds 12-digit Aadhaar numbers despite being labelled as a US Social Security Number. Aadhaar is India's biometric national ID (linked to fingerprints and iris scans), classified as sensitive personal data under DPDPA 2023. Its mislabelling means it may have bypassed consent workflows entirely — a dataset receiving this column likely never collected Aadhaar-specific consent. A compromised Aadhaar cannot be changed, and its misuse enables financial fraud, SIM swapping, and identity theft at scale. Action: suppress immediately, audit the data collection pipeline, and verify consent before any further processing.",
		followups: [
			"Why does the SSN column contain Aadhaar numbers?",
			"Can I store a hashed version of Aadhaar instead?",
			"What consent is required under DPDPA 2023 for Aadhaar?",
		],
		updates: null,
	},
	"Why is Aadhaar treated differently from other IDs?": {
		response:
			"Aadhaar is unique because it is **biometric** — permanently linked to an individual's fingerprints and iris scans — and **non-revocable**. Unlike a password or even a PAN card, a leaked Aadhaar cannot be replaced. Under DPDPA 2023, it is classified as sensitive personal data requiring explicit, purpose-limited consent separate from general privacy notices. Misuse enables identity theft, SIM swapping, and fraudulent financial transactions at scale. This dataset stores Aadhaar numbers in a column labelled 'SSN', suggesting they were collected or transferred without appropriate disclosure — making this both a privacy risk and a potential regulatory violation.",
		followups: [
			"What is the penalty for a DPDPA 2023 violation?",
			"Can I keep Aadhaar if I encrypt it?",
			"What is the most risky column in this dataset?",
		],
		updates: null,
	},
	"What does format-preserving encryption mean for Email?": {
		response:
			"Format-preserving encryption (FPE) encrypts an email address while keeping it in a syntactically valid email format. For example, **priya.sharma@gmail.com** might become **x7k2.q9wm@gcpj4.tnd** — the local-part @ domain structure is preserved, so downstream systems that validate email format won't reject it, and the column can still be used as a join key across datasets without revealing the actual address. We use FPE for Email here because it is likely referenced across multiple tables. If referential integrity isn't needed, standard encryption is simpler and equally secure.",
		followups: [
			"When should I use standard encryption instead of FPE?",
			"Can format-preserving encryption be reversed?",
			"Which other columns in this dataset could use FPE?",
		],
		updates: null,
	},
	"Why does the SSN column contain Aadhaar numbers?": {
		response:
			"Most likely a **US data schema was reused for Indian patient data collection** without updating column names. This is a common mistake when organisations adopt international healthcare templates (HL7, FHIR profiles designed for US use) and adapt them for Indian deployments without renaming jurisdiction-specific fields. The 12-digit format of Aadhaar vs the 9-digit XXX-XX-XXXX format of US SSN makes this detectable by value analysis, which is exactly what the column fingerprint check flagged. The fix is straightforward: rename the column to 'AadhaarNumber' in the source schema and update all downstream consumers.",
		followups: [
			"What is the most risky column in this dataset?",
			"What consent is required under DPDPA 2023 for Aadhaar?",
			"Can I store a hashed version of Aadhaar instead?",
		],
		updates: null,
	},
	"Can I keep Diagnosis if I generalise it to a category?": {
		response:
			"Yes, but only for strictly controlled internal analytics. The Diagnosis column in this dataset includes **mental health conditions** (Anxiety, Depression) and **PCOD** — these fall under extra-sensitive health data under DPDPA 2023 and ICMR research ethics, carrying stigma risk beyond ordinary medical conditions. If you generalise (e.g. Anxiety → Mental Health, PCOD → Metabolic/Endocrine), internal use may be permitted, but **external sharing — even in generalised form — requires a Data Protection Impact Assessment (DPIA) sign-off**. Never include the raw Diagnosis column in any externally shared version of this dataset.",
		followups: [
			"What generalisation categories make sense for Diagnosis?",
			"What is a DPIA and when is it required?",
			"Which diagnoses are considered extra-sensitive under DPDPA 2023?",
		],
		updates: null,
	},
	"Can I store a hashed version of Aadhaar instead?": {
		response:
			"Hashing Aadhaar is **not sufficient** for compliance. A hash of a known national ID is reversible via pre-computation — Aadhaar numbers follow a known 12-digit numeric format with a Verhoeff checksum, so an attacker can hash the entire valid Aadhaar space (~10¹² candidates filtered by checksum) and look up any hash in the dataset. Even salted hashing carries risk because the salt must be stored somewhere accessible. DPDPA 2023 requires that Aadhaar not be stored or processed beyond its collection purpose. The recommended action is **suppression** — remove it from the dataset entirely and keep it only in the source system of record with appropriate access controls.",
		followups: [
			"What is the most risky column in this dataset?",
			"Why is Aadhaar treated differently from other IDs?",
			"What consent is required under DPDPA 2023 for Aadhaar?",
		],
		updates: null,
	},
};

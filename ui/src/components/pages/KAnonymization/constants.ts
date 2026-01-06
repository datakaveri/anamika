export const MEDICAL_GENERALIZATION_OPTIONS = ["Height", "Weight", "Age", "PIN Code"];

export const SPATIO_TEMPORAL_GENERALIZATION_OPTIONS = [
	"last_stop_id",
	"trip_delay",
	"trip_id",
	"speed",
];

export const CHUNKING_MEDICAL_QUASI_IDENTIFIERS = [
	"Blood Group",
	"Age",
	"BMI",
	"PIN Code",
	"Gender",
];

export const CHUNKING_TYPE_MAPPING = {
	Age: "int",
	BMI: "float",
	"PIN Code": "int",
} as const;

export const SENSITIVE_PARAMETER_OPTIONS = [
	"Health Condition",
];

const K_ANONYMIZATION_CONSTANTS = {
	MEDICAL_GENERALIZATION_OPTIONS,
	SPATIO_TEMPORAL_GENERALIZATION_OPTIONS,
	CHUNKING_MEDICAL_QUASI_IDENTIFIERS,
	CHUNKING_TYPE_MAPPING,
	SENSITIVE_PARAMETER_OPTIONS,
};

export default K_ANONYMIZATION_CONSTANTS;
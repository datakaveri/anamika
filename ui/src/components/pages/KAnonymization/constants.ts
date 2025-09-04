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

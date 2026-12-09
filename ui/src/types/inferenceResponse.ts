export type InferenceResponse = {
	dataType: "spatioTemporal" | "medical";
	epsVsMae: object;
	epsVsMaePerHat?: object;
	output: object;
};

export type InferenceResponse = {
	dataType: "spatioTemporal" | "medical";
	EpsVSMAE_mean: object;
	EpsVSMAEperHAT_mean: object;
	noisyQueryOutput_mean: object;
};

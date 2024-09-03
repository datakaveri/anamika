/* eslint-disable @typescript-eslint/ban-ts-comment */
/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck

import data from "@/assets/EpsVSMAEperHAT.json";

export const reformat = () => {
	const output: any = {};

	for (const key in data) {
		const [firstPart, hexId] = key.split(" ");
		const epsilons = [];
		const values = [];

		for (const epsilon in data[key]) {
			epsilons.push(+Number(epsilon).toFixed(2));
			values.push(data[key][epsilon]);
		}

		if (!output[firstPart]) {
			output[firstPart] = [];
		}

		output[firstPart].push({
			hexId: hexId,
			epsilon: epsilons,
			values: values,
		});
	}

	return output;
};

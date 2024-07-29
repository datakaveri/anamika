import geojson2h3 from "geojson2h3";

export const transformData = (data, timeStamp) => {
	const output = {};

	for (const key in data) {
		const [level, id] = key.split(" ");

		if (!output[level]) {
			output[level] = {};
		}

		output[level][id] = data[key];
	}

	const h3Indexes: string[] = Object.keys(output[timeStamp]);

	const feature = geojson2h3.h3SetToFeatureCollection(
		h3Indexes,
		(h3Index) => {
			const propertiesData = output[timeStamp][h3Index];

			return {
				h3Index: h3Index,
				noisy_output: propertiesData.noisy_output,
				query_output: propertiesData.query_output,
			};
		}
	);

	return feature;
};

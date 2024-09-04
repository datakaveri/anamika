/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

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

  const feature = geojson2h3.h3SetToFeatureCollection(h3Indexes, (h3Index) => {
    const propertiesData = output[timeStamp][h3Index];

    return {
      h3Index: h3Index,
      noisy_output: propertiesData["mean of speed"],
      query_output: propertiesData["noisy mean of speed"],
    };
  });

  return feature;
};

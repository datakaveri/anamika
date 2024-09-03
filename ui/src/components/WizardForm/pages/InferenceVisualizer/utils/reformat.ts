/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import geojson2h3 from "geojson2h3";
import { getTimestampMarks } from "./getMarks";

export function convertTimeToHM(time) {
  const [hour, minute] = time.split(":");
  const convertedMinute = parseInt(minute, 10); // Remove leading zero by converting to an integer
  return `${hour}_${convertedMinute}`;
}

export const transformData = (data, timeStamp, query) => {
  const output = {};

  const marks = getTimestampMarks(data);

  const timeKey = convertTimeToHM(
    marks.find((mark) => mark.value === timeStamp)?.mark
  );

  for (const key in data) {
    const [level, id] = key.split(" ");

    if (!output[level]) {
      output[level] = {};
    }

    output[level][id] = data[key];
  }

  const h3Indexes: string[] = Object.keys(output[timeKey]);

  const feature = geojson2h3.h3SetToFeatureCollection(h3Indexes, (h3Index) => {
    const propertiesData = output[timeKey][h3Index];

    return {
      h3Index: h3Index,
      query_output: propertiesData[`${query} of speed`],
      noisy_output: propertiesData[`noisy ${query} of speed`],
    };
  });

  return feature;
};

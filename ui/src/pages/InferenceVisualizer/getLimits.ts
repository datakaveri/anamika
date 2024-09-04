/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

export const getLimits = (data: object) => {
  const output = {};

  for (const key in data) {
    const [level, id] = key.split(" ");

    if (!output[level]) {
      output[level] = {};
    }

    output[level][id] = data[key];
  }

  const timestamps = Object.keys(output);
  return [Math.min(...timestamps), Math.max(...timestamps)];
};

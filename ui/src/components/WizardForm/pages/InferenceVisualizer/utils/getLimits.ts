/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

function formatTime(key) {
  const [hour, minute] = key.split(" ")[0].split("_");
  const formattedMinute = minute.padStart(2, "0"); // Add leading zero if necessary
  return `${hour}:${formattedMinute}`;
}

export function findMinMaxTime(data) {
  const times = Object.keys(data).map(formatTime);

  const minTime = times.reduce(
    (min, time) => (time < min ? time : min),
    times[0]
  );
  const maxTime = times.reduce(
    (max, time) => (time > max ? time : max),
    times[0]
  );

  return [minTime, maxTime];
}

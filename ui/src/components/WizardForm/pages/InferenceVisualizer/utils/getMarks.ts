/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

function formatTimeToHM(time) {
  const [hour, minute] = time.split("_");
  const formattedMinute = minute.padStart(2, "0"); // Ensures 0 is added for single digit minutes
  return `${hour}:${formattedMinute}`;
}

export function getTimestampMarks(data) {
  // Extract and format the time keys
  const marks = Object.keys(data).map((key) =>
    formatTimeToHM(key.split(" ")[0])
  );

  // Remove duplicates and sort the marks in ascending order
  const uniqueSortedMarks = [...new Set(marks)];

  const timeSortedDict = uniqueSortedMarks.sort((a, b) => {
    const [aHour, aMinute] = a.split(":").map(Number);
    const [bHour, bMinute] = b.split(":").map(Number);

    return aHour - bHour || aMinute - bMinute;
  });

  return timeSortedDict.map((mark, index) => ({
    mark: mark,
    value: index,
  }));
}

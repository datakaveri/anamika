/**
 * Ink for echarts text, for a chart drawn straight onto the page.
 *
 * Echarts draws to a transparent canvas and defaults every label, axis name and
 * legend entry to a dark grey — which is correct on the light page and invisible
 * on the dark one. The charts here also hardcode `fill: "#333"` for their axis
 * titles, which has the same problem.
 *
 * Setting `textStyle` at the root of an option object is what makes this reach
 * the labels echarts draws itself; the axis titles are `graphic` elements and
 * have to take it explicitly.
 */
export const chartInk = (isDark: boolean) => (isDark ? "#8090a8" : "#333");

/** Axis lines and splitlines, same reasoning as chartInk. */
export const chartLine = (isDark: boolean) =>
	isDark ? "rgba(128, 144, 168, 0.28)" : "#ccc";

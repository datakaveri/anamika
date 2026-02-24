export function toBarChartData(
	stats: Record<string, number>
): { labels: string[]; values: number[] } {
	const entries = Object.entries(stats).sort(
		([a], [b]) => Number(a) - Number(b)
	);
	return {
		labels: entries.map(([k]) => k),
		values: entries.map(([, v]) => v),
	};
}

import ReactEcharts from "echarts-for-react";

export interface BarChartProps {
	binLabels: string[];
	histogram: number[];
	trueHistogram?: number[];
	noisyHistogram?: number[];
	title?: string;
	attribute?: string;
	xAxisLabel?: string;
	yAxisLabel?: string;
}

const BarChart = ({
	binLabels,
	histogram,
	trueHistogram,
	noisyHistogram,
	title,
	attribute,
	xAxisLabel,
	yAxisLabel = "Count",
}: BarChartProps) => {
	const chartTitle =
		title ?? (attribute ? `Histogram: ${attribute}` : "Histogram");

	const option: echarts.EChartsOption = {
		title: { text: chartTitle, left: "center" },
		tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
		grid: { left: "3%", right: "4%", bottom: "3%", containLabel: true },
		xAxis: {
			type: "category",
			data: binLabels,
			name: xAxisLabel,
			axisLabel: { rotate: binLabels.length > 10 ? 45 : 0 },
		},
		yAxis: { type: "value", name: yAxisLabel },
		series:
			trueHistogram && noisyHistogram
				? [
						{
							name: "True",
							type: "bar",
							data: trueHistogram,
							barWidth: 36,
							itemStyle: { color: "#1976d2" },
							z: 1,
							emphasis: { focus: "series" },
						},
						{
							name: "Noisy",
							type: "bar",
							data: noisyHistogram,
							barWidth: 10,
							barGap: "-100%",
							itemStyle: { color: "#d32f2f" },
							z: 3,
							emphasis: { focus: "series" },
						},
				  ]
				: [
						{
							name: "Count",
							type: "bar",
							data: histogram,
							emphasis: { focus: "series" },
						},
				  ],
	};

	return (
		<ReactEcharts
			option={option}
			style={{ width: "100%", height: "400px" }}
			opts={{ renderer: "canvas" }}
		/>
	);
};

export default BarChart;

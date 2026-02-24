import ReactEcharts from "echarts-for-react";

export interface BarChartProps {
	binLabels: string[];
	histogram: number[];
	title?: string;
	attribute?: string;
	xAxisLabel?: string;
	yAxisLabel?: string;
}

const BarChart = ({
	binLabels,
	histogram,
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
		series: [
			{ name: "Count", type: "bar", data: histogram, emphasis: { focus: "series" } },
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

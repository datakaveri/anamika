import ReactEcharts from "echarts-for-react";
import { useTheme } from "@mui/material/styles";
import { chartInk } from "./chartTheme";

interface TimeSeriesGraphProps {
	data: object; // The data object that contains epsilon values and errors
	mode: "popup" | "full"; // Use this prop to differentiate between popup and full component
	title?: string; // Optional title for the graph
	showToolbox?: boolean; // Whether to show the toolbox (for full view)
}

// Unified TimeSeriesGraph Component
const TimeSeriesGraph = ({
	data,
	mode,
	title,
	showToolbox,
}: TimeSeriesGraphProps) => {
	// Extract epsilon values and sort them
	const epsilon = Object.keys(data);
	const xAxisNumber: number[] = epsilon.map(Number).sort((a, b) => a - b);
	const seriesData: number[][] = [];

	// Prepare series data
	xAxisNumber.map((element) => {
		if (Number.isInteger(element)) {
			seriesData.push([element, data[`${element}.0`]]);
		} else {
			seriesData.push([element, data[element]]);
		}
	});

	// ECharts option configuration
	const ink = chartInk(useTheme().palette.mode === "dark");

	const option: echarts.EChartsOption = {
		// Reaches every label echarts draws for itself; the axis titles in
		// `graphic` below set it again because they are drawn, not themed.
		textStyle: { color: ink },
		toolbox: showToolbox
			? {
					orient: "horizontal",
					top: "top",
					left: "75%",
					feature: {
						saveAsImage: {},
						dataView: {},
						magicType: { type: ["line", "bar"] },
					},
			  }
			: undefined,
		xAxis: {
			splitLine: { show: false },
		},
		yAxis: {
			type: "log",
			logBase: 10,
			splitLine: { show: false },
			axisLine: { show: true },
		},
		title: title
			? {
					text: title,
			  }
			: undefined,
		tooltip: {
			trigger: "axis",
			formatter: (params) => `<b>Epsilon:</b> ${params[0].data[0]} <br />
			<b>Mean Absolute Error:</b> ${Number(params[0].data[1]).toFixed(3)}`,
		},
		series: [
			{
				data: seriesData,
				type: "line",
				smooth: true,
				showSymbol: false,
			},
		],
		graphic: [
			{
				type: "text",
				left: "center",
				top: "bottom",
				style: {
					fill: ink,
					text: "Epsilon",
					font: "12px Microsoft YaHei",
				},
			},
			{
				type: "text",
				rotation: 1.5706,
				left: "left",
				top: "center",
				style: {
					fill: ink,
					text: "Mean Absolute Error",
					font: "12px Microsoft YaHei",
				},
			},
		],
	};

	// Render the component based on mode
	return (
		<div>
			<ReactEcharts
				option={option}
				style={{
					width: "100%",
					height: mode === "popup" ? "300px" : "70vh",
				}}
			/>
		</div>
	);
};

export default TimeSeriesGraph;

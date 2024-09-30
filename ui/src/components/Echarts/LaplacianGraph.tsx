/* eslint-disable @typescript-eslint/ban-ts-comment */
import ReactEcharts from "echarts-for-react";
import { Slider, Box, Typography } from "@mui/material";

interface LaplacianGraphProps {
	meanSpeed?: number; // only used for mode "meanSpeed"
	meanAbsoluteError?: number; // used for mode "meanSpeed"
	count?: number; // only used for mode "count"
	mode: "meanSpeed" | "count"; // to differentiate between the two modes
	epsilon: number;
	handleEpsilonChange: (_: Event, newValue: number | number[]) => void;
}

const LaplacianGraph = ({
	meanSpeed,
	meanAbsoluteError,
	count,
	mode,
	epsilon,
	handleEpsilonChange,
}: LaplacianGraphProps) => {
	// Generate laplacian data based on the mode
	const generateLaplacianData = () => {
		const xValues = Array.from({ length: 61 }, (_, i) => i); // x from 0 to 60

		// For meanSpeed mode
		if (
			mode === "meanSpeed" &&
			meanSpeed !== undefined &&
			meanAbsoluteError !== undefined
		) {
			return xValues.map((x) => [
				x,
				(1 / (2 * meanAbsoluteError)) *
					Math.exp(-Math.abs(x - meanSpeed) / meanAbsoluteError),
			]);
		}

		// For count mode
		if (mode === "count" && count !== undefined) {
			const b = 1 / epsilon;
			return xValues.map((x) => [
				x,
				(1 / (2 * b)) * Math.exp(-Math.abs(x - count) / b),
			]);
		}

		return [];
	};

	const laplacianData = generateLaplacianData();

	// Echarts configuration
	const option: echarts.EChartsOption = {
		xAxis: { splitLine: { show: false } },
		yAxis: {
			splitLine: { show: false },
			axisLabel: { show: false },
		},
		tooltip: {
			trigger: "axis",
			formatter: (params) =>
				`<b>X:</b> ${
					params[0].data[0]
				} <br /><b>Y:</b> ${params[0].data[1].toFixed(6)}`,
		},
		series: [
			{
				data: laplacianData,
				type: "line",
				smooth: true,
				showSymbol: false,
				markLine: {
					data: [
						{
							xAxis: mode === "meanSpeed" ? meanSpeed : count,
							lineStyle: {
								type: "dotted",
								color: "red",
								width: 2,
							},
							label: {
								show: false,
								formatter: `True Value: ${
									mode === "meanSpeed" ? meanSpeed : count
								}`,
								position: "insideEndTop",
								color: "red",
							},
							emphasis: { lineStyle: { width: 2 } },
						},
					],
				},
			},
		],
		graphic: [
			{
				type: "text",
				left: "center",
				top: "bottom",
				style: {
					fill: "#333",
					text: "X",
					font: "12px Microsoft YaHei",
				},
			},
			{
				type: "text",
				rotation: 1.5706,
				left: "left",
				top: "center",
				style: {
					fill: "#333",
					text: "Probability Density",
					font: "12px Microsoft YaHei",
				},
			},
		],
	};

	// Marks for the Slider
	const marks = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].map((mark) => ({
		value: Math.log10(mark),
	}));

	return (
		<Box>
			<ReactEcharts
				option={option}
				style={{
					width: "400px",
					height: mode === "meanSpeed" ? "300px" : "190px",
				}}
			/>
			<Typography gutterBottom>Epsilon</Typography>
			<Slider
				value={Math.log10(epsilon)}
				onChange={handleEpsilonChange}
				step={null}
				marks={marks}
				min={Math.log10(0.1)}
				max={Math.log10(100)}
				scale={(x) => Math.pow(10, x)}
				valueLabelFormat={(value) => value.toFixed(2)}
				valueLabelDisplay="auto"
				style={{ width: "63%" }}
			/>
		</Box>
	);
};

export default LaplacianGraph;

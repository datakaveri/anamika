/* eslint-disable @typescript-eslint/ban-ts-comment */
import ReactEcharts from "echarts-for-react";
import { RootState } from "@/store/store";
import { formatEpsilon } from "@/utils/epsTo2Decimals";
import { useSelector } from "react-redux";
import EpsilonSlider from "../EpsilonSlider/oneDecimalEps";
import { useTheme } from "@mui/material/styles";
import { chartInk } from "./chartTheme";

interface LaplacianGraphProps {
	meanSpeed?: number; // only used for mode "meanSpeed"
	meanAbsoluteError?: number; // used for mode "meanSpeed"
	count?: number; // only used for mode "count"
	mode: "meanSpeed" | "count"; // to differentiate between the two modes
}

const LaplacianGraph = ({
	meanSpeed,
	meanAbsoluteError,
	count,
	mode,
}: LaplacianGraphProps) => {
	const epsilonValue = useSelector(
		(state: RootState) => state.epsilonSlider.value,
	);

	const epsilon = formatEpsilon(epsilonValue);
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
			const b = 1 / parseFloat(epsilon);
			return xValues.map((x) => [
				x,
				(1 / (2 * b)) * Math.exp(-Math.abs(x - count) / b),
			]);
		}

		return [];
	};

	const laplacianData = generateLaplacianData();

	// Echarts configuration
	const ink = chartInk(useTheme().palette.mode === "dark");

	const option: echarts.EChartsOption = {
		// Reaches every label echarts draws for itself; the axis titles in
		// `graphic` below set it again because they are drawn, not themed.
		textStyle: { color: ink },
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
					fill: ink,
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
					fill: ink,
					text: "Probability Density",
					font: "12px Microsoft YaHei",
				},
			},
		],
	};

	return (
		<>
			<ReactEcharts
				option={option}
				style={{
					width: "300px",
					height: "300px",
				}}
			/>
			<EpsilonSlider />
		</>
	);
};

export default LaplacianGraph;

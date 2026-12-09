/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import ReactEcharts from "echarts-for-react";
import { useTheme } from "@mui/material/styles";
import { chartInk } from "@/components/ReusableComponents/Echarts/chartTheme";

interface Props {
	data: object;
}

const TimeSeriesPopupComponent = ({ data }: Props) => {
	const epsilon = Object.keys(data);

	const xAxisNumber: number[] = epsilon.map(Number).sort((a, b) => a - b);
	const seriesData: number[][] = [];

	xAxisNumber.map((element) => {
		if (Number.isInteger(element)) {
			seriesData.push([element, data[`${element}.0`]]);
		} else {
			seriesData.push([element, data[element]]);
		}
	});

	const ink = chartInk(useTheme().palette.mode === "dark");

	const option: echarts.EChartsOption = {
		// Reaches every label echarts draws for itself; the axis titles in
		// `graphic` below set it again because they are drawn, not themed.
		textStyle: { color: ink },
		xAxis: {
			splitLine: {
				show: false,
			},
		},
		yAxis: {
			type: "log",
			logBase: 10,
			splitLine: {
				show: false,
			},
			axisLine: {
				show: true,
			},
		},
		tooltip: {
			trigger: "axis",
			formatter: (params) => {
				return `<b>Epsilon:</b> ${params[0].data[0]} <br /> 
						<b>Mean Absolute Error:</b> ${Number(params[0].data[1]).toFixed(3)}`;
			},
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
					overflow: "break",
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
					overflow: "break",
					text: "Mean Absolute Error",
					font: "12px Microsoft YaHei",
				},
			},
		],
	};

	return (
		<div>
			<ReactEcharts
				option={option}
				style={{
					width: "100%",
					height: "300px",
				}}
				className="echart"
			/>
		</div>
	);
};

export default TimeSeriesPopupComponent;

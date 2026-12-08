/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import { getRunInference } from "@/store/getInference/getInferenceSlice";
import ReactEcharts from "echarts-for-react";
import { useContext } from "react";
import { useSelector } from "react-redux";
import { FormValuesContext } from ".";
import { useTheme } from "@mui/material/styles";
import { chartInk } from "@/components/ReusableComponents/Echarts/chartTheme";

const TimeSeriesComponent = () => {
	const getInferenceResponse = useSelector(getRunInference);

	const values = useContext(FormValuesContext);

	const epsilon =
		values["spatioTemporal"]["differential_privacy"]["dp_query"] === "count"
			? Object.keys(getInferenceResponse.epsilon_vs_error)
			: Object.keys(getInferenceResponse.epsilon_vs_averaged_error);

	const xAxisNumber: number[] = epsilon.map(Number).sort((a, b) => a - b);

	const seriesData: number[][] = [];

	values["spatioTemporal"]["differential_privacy"]["dp_query"] === "count"
		? xAxisNumber.map((element) => {
				if (Number.isInteger(element)) {
					seriesData.push([
						element,
						getInferenceResponse.epsilon_vs_error[`${element}.0`],
					]);
				} else {
					seriesData.push([
						element,
						getInferenceResponse.epsilon_vs_error[element],
					]);
				}
		  })
		: xAxisNumber.map((element) => {
				if (Number.isInteger(element)) {
					seriesData.push([
						element,
						getInferenceResponse.epsilon_vs_averaged_error[
							`${element}.0`
						],
					]);
				} else {
					seriesData.push([
						element,
						getInferenceResponse.epsilon_vs_averaged_error[element],
					]);
				}
		  });

	const ink = chartInk(useTheme().palette.mode === "dark");

	const option: echarts.EChartsOption = {
		// Reaches every label echarts draws for itself; the axis titles in
		// `graphic` below set it again because they are drawn, not themed.
		textStyle: { color: ink },
		toolbox: {
			orient: "horizontal",
			top: "top",
			left: "80%",
			feature: {
				saveAsImage: {},
				dataView: {},
				magicType: {
					type: ["line", "bar"],
				},
			},
		},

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
		title: {
			text: "Epsilon vs Mean Absolute Error Graph",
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
				name: "Epsilon vs Mean Absolute Error",
				data: seriesData,
				type: "line",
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
					font: "20px Microsoft YaHei",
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
					font: "20px Microsoft YaHei",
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
					height: "70vh",
					padding: "20px",
				}}
				className="echart"
			/>
		</div>
	);
};

export default TimeSeriesComponent;

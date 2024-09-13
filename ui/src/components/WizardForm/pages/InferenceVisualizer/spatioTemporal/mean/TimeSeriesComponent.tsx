/* eslint-disable no-mixed-spaces-and-tabs */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { FormValuesContext } from "@/components/WizardForm";
import { getPipelineResponse } from "@/store/pipeline/pipelineSlice";
import ReactEcharts from "echarts-for-react";
import { useContext } from "react";
import { useSelector } from "react-redux";

const TimeSeriesComponent = () => {
	const pipelineResponse = useSelector(getPipelineResponse);
	const values: any = useContext(FormValuesContext);

	const epsilon =
		values["spatioTemporal"]["differential_privacy"]["dp_query"] === "count"
			? Object.keys(pipelineResponse.epsilon_vs_error)
			: Object.keys(pipelineResponse.epsilon_vs_averaged_error);

	const xAxisNumber: number[] = epsilon.map(Number).sort((a, b) => a - b);

	const seriesData: number[][] = [];

	values["spatioTemporal"]["differential_privacy"]["dp_query"] === "count"
		? xAxisNumber.map((element) => {
				if (Number.isInteger(element)) {
					seriesData.push([
						element,
						pipelineResponse.epsilon_vs_error[`${element}.0`],
					]);
				} else {
					seriesData.push([
						element,
						pipelineResponse.epsilon_vs_error[element],
					]);
				}
		  })
		: xAxisNumber.map((element) => {
				if (Number.isInteger(element)) {
					seriesData.push([
						element,
						pipelineResponse.epsilon_vs_averaged_error[
							`${element}.0`
						],
					]);
				} else {
					seriesData.push([
						element,
						pipelineResponse.epsilon_vs_averaged_error[element],
					]);
				}
		  });

	const option: echarts.EChartsOption = {
		toolbox: {
			orient: "horizontal",
			top: "top",
			left: "75%",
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
			formatter: (params: any) => {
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
				markLine: {},
			},
		],
		// markLine: {
		// 	// data: [
		// 	// 	{
		// 	// 		name: "k",
		// 	// 		xAxis: values.differential_privacy.dp_epsilon,
		// 	// 		lineStyle: {
		// 	// 			color: "red",
		// 	// 		},
		// 	// 		symbol: "none",
		// 	// 	},
		// 	// ],
		// },
		markLine: {
			data: [
				{
					name: "k",
					xAxis: values.spatioTemporal.differential_privacy
						.dp_epsilon,
					lineStyle: {
						color: "red",
					},
					symbol: "none",
				},
			],
		},
		graphic: [
			{
				type: "text",
				left: "center",
				top: "bottom",
				style: {
					fill: "#333",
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
					fill: "#333",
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

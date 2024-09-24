/* eslint-disable @typescript-eslint/no-explicit-any */
import ReactEcharts from "echarts-for-react";
import { getPipelineResponse } from "@/store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { FormValuesContext } from "@/components/WizardForm";
import { useContext } from "react";
import "./styles.scss";
import { Typography } from "@mui/material";

const EChartComponentUpdated = () => {
	const pipelineResponse = useSelector(getPipelineResponse);
	const timeValue = useSelector((state: RootState) => state.timeSlider.value);
	const values: any = useContext(FormValuesContext);

	const pins: string[] = [];
	const positivityRatios: number[] = [];
	const noisyPositivityRatios: number[] = [];
	const summationBars: number[] = [];

	pipelineResponse.data[timeValue].data.map((el: any) => {
		pins.push(el[values.dp_aggregate_attribute]);

		positivityRatios.push(el[values.dp_output_attribute][0]);
		noisyPositivityRatios.push(
			el["Noisy " + `${values.dp_output_attribute}`][0] -
				el[values.dp_output_attribute][0]
		);
		if (
			el[values.dp_output_attribute][0] +
				(el["Noisy " + `${values.dp_output_attribute}`][0] -
					el[values.dp_output_attribute][0]) >
			0
		) {
			summationBars.push(
				el[values.dp_output_attribute][0] +
					(el["Noisy " + `${values.dp_output_attribute}`][0] -
						el[values.dp_output_attribute][0])
			);
		} else summationBars.push(0);
	});

	const option: echarts.EChartsOption = {
		toolbox: {
			left: "right",
			feature: {
				saveAsImage: {},
				dataView: {},
				magicType: {
					type: ["line", "bar"],
				},
			},
		},
		tooltip: {
			trigger: "axis",
			axisPointer: {
				type: "shadow",
			},
		},
		legend: {},
		grid: {
			left: "3%",
			right: "4%",
			bottom: "3%",
			containLabel: true,
		},
		xAxis: [
			{
				type: "category",
				data: pins,
			},
		],
		yAxis: [
			{
				type: "value",
			},
		],
		series: [
			{
				name: "True Value",
				type: "bar",
				stack: "Ad",
				emphasis: {
					focus: "series",
				},
				data: positivityRatios,
			},
			{
				name: "Noise",
				type: "bar",
				stack: "Ad",
				emphasis: {
					focus: "series",
				},
				data: noisyPositivityRatios,
			},
			{
				name: "Differentially Private Value",
				type: "bar",
				stack: "sum",
				barWidth: 5,
				emphasis: {
					focus: "series",
				},
				data: summationBars,
			},
		],
		graphic: [
			{
				type: "text",
				z: 100,
				left: "center",
				top: "bottom",
				style: {
					fill: "#333",
					width: 220,
					overflow: "break",
					text: `${values.dp_aggregate_attribute}`,
					font: "15px Microsoft YaHei",
				},
			},
			{
				type: "text",
				rotation: 1.5706,
				z: 100,
				left: "1%",
				top: "middle",
				style: {
					fill: "#333",
					width: 220,
					overflow: "break",
					text: "Values",
					font: "18px Microsoft YaHei",
				},
			},
		],
	};

	return (
		<>
			<ReactEcharts
				option={option}
				style={{
					height: "400px",
					width: "800px",
				}}
				className="echart"
			/>
			<div className="kEpsilonValueComponent">
				<center>
					<Typography variant="body2">
						Epsilon:{" "}
						{pipelineResponse.data[timeValue].epsilon.toFixed(4)}
					</Typography>
				</center>
			</div>
		</>
	);
};

export default EChartComponentUpdated;

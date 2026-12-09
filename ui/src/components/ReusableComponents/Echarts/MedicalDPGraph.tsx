/* eslint-disable @typescript-eslint/no-explicit-any */
import { useContext } from "react";
import ReactEcharts from "echarts-for-react";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { FormValuesContext } from "@/components/pages";
import { formatEpsilon } from "@/utils/epsTo3Decimals";
import EpsilonSlider from "../EpsilonSlider/threeDecimalEps";
import { useTheme } from "@mui/material/styles";
import { chartInk } from "./chartTheme";

interface EChartComponentProps {
	anonymisedOutput: Record<string, any>;
	noiseVector: Record<string, any>;
}

const EChartComponentUpdated: React.FC<EChartComponentProps> = ({
	anonymisedOutput,
	noiseVector,
}) => {
	const values: any = useContext(FormValuesContext);
	const epsilonValue = useSelector(
		(state: RootState) => state.epsilonSlider.value,
	);

	const epsilon = formatEpsilon(epsilonValue);

	const pins: string[] = [];
	const trueCounts: number[] = [];
	const noisyCounts: number[] = [];

	Object.entries(anonymisedOutput).forEach(([attributes, data]: any) => {
		pins.push(attributes);
		trueCounts.push(
			data[
				`${values.medical.differential_privacy.dp_query} of ${values.medical.differential_privacy.dp_output_attribute}`
			],
		);

		noisyCounts.push(noiseVector[epsilon.toString()][attributes]);
	});
	const ink = chartInk(useTheme().palette.mode === "dark");

	const option: echarts.EChartsOption = {
		// Reaches every label echarts draws for itself; the axis titles in
		// `graphic` below set it again because they are drawn, not themed.
		textStyle: { color: ink },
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
				name: "True Count",
				type: "bar",
				emphasis: {
					focus: "series",
				},
				data: trueCounts,
			},
			{
				name: "Noisy Count",
				type: "bar",
				emphasis: {
					focus: "series",
				},
				data: noisyCounts,
			},
		],
		graphic: [
			{
				type: "text",
				z: 100,
				left: "center",
				top: "bottom",
				style: {
					fill: ink,
					width: 220,
					overflow: "break",
					text: `${values.medical.differential_privacy.dp_aggregate_attribute}`,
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
					fill: ink,
					width: 220,
					overflow: "break",
					text: `${values.medical.differential_privacy.dp_query} of ${values.medical.differential_privacy.dp_output_attribute}`,
					font: "18px Microsoft YaHei",
				},
			},
		],
	};

	return (
		<>
			<div
				style={{
					width: "100%",
					display: "flex",
					justifyContent: "center",
				}}
			>
				<ReactEcharts
					option={option}
					style={{ height: "500px", width: "800px" }}
				/>
			</div>

			<EpsilonSlider />
		</>
	);
};

export default EChartComponentUpdated;

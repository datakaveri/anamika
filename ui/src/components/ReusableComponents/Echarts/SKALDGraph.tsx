/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import ReactEcharts from "echarts-for-react";
import type { EChartsOption } from "echarts";

interface TwoBarGraphProps {
	values: [number | string, number | string];
	labels?: [string, string];
	title?: string;
	height?: number | string;
}

function toNumber(value: unknown, fallback = 0): number {
	const n = Number(value);
	return Number.isFinite(n) ? n : fallback;
}

function createTwoBarOption(
	title: string,
	categories: [string, string],
	values: [number, number],
): EChartsOption {
	return {
		title: { text: title, left: "center" },
		tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
		toolbox: {
			left: "right",
			feature: {
				saveAsImage: {},
				dataView: {},
				magicType: { type: ["line", "bar"] },
			},
		},
		grid: { left: "3%", right: "4%", bottom: "3%", containLabel: true },
		xAxis: [{ type: "category", data: categories }],
		yAxis: [{ type: "value" }],
		series: [
			{
				name: title,
				type: "bar",
				data: values,
				barMaxWidth: "40%",
				barCategoryGap: "35%",
			},
		],
	};
}

const SKALDGraph: React.FC<TwoBarGraphProps> = ({
	values,
	labels,
	title,
	height,
}) => {
	const categories: [string, string] = labels ?? [
		"lowest_dm_star",
		"arx_dm_star",
	];
	const yValues: [number, number] = [
		toNumber(values[0]),
		toNumber(values[1]),
	];
	const chartTitle = title ?? "Comparison";

	const option = createTwoBarOption(chartTitle, categories, yValues);

	return (
		<ReactEcharts
			option={option}
			style={{ height: height ?? "420px", width: "100%" }}
		/>
	);
};

export default SKALDGraph;

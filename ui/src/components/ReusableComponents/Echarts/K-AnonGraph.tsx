/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/ban-ts-comment */

import ReactEcharts from "echarts-for-react";
import { EChartsOption, graphic } from "echarts";

interface KAnonmymisedEChartProps {
	data: Record<string, number>;
	K: number;
}

const KAnonmymisedEChart: React.FC<KAnonmymisedEChartProps> = ({ data, K }) => {
	const numericKeys = Object.keys(data)
		.map((key) => Number(key))
		.filter((value) => Number.isFinite(value) && value >= 0);
	const maxObservedKey = numericKeys.length ? Math.max(...numericKeys) : 0;
	const maxX = Math.max(Math.ceil(K), maxObservedKey);

	const keys: string[] = [];
	const values: number[] = [];
	for (let i = 0; i <= maxX; i++) {
		keys.push(i.toString());
		values.push(data[i.toString()] ?? 0);
	}

	const option: EChartsOption = {
		toolbox: {
			left: "78%",
			feature: {
				dataView: { show: true, readOnly: false },
				restore: { show: true },
				saveAsImage: { show: true },
			},
		},
		xAxis: {
			name: "Size of Equivalence Class",
			nameLocation: "middle",
			nameTextStyle: {
				padding: 10,
				fontSize: 15,
			},
			type: "category",
			data: keys,
		},
		yAxis: {
			nameTextStyle: {
				padding: 10,
				fontSize: 15,
			},
			name: "Number of Equivalence Classes",
			nameLocation: "middle",
			type: "value",
		},
		dataZoom: [
			{
				type: "inside",
			},
		],
		tooltip: {},
		title: {
			text: "Equivalence Class Size Distribution",
			left: "center",
		},
		series: [
			{
				name: "Size Distribution",
				data: values,
				type: "bar",
				animationDelay: function (idx) {
					return idx * 10;
				},
				itemStyle: {
					color: new graphic.LinearGradient(0, 0, 0, 1, [
						{ offset: 0, color: "#83bff6" },
						{ offset: 0.5, color: "#188df0" },
						{ offset: 1, color: "#188df0" },
					]),
				},
				emphasis: {
					itemStyle: {
						color: new graphic.LinearGradient(0, 0, 0, 1, [
							{ offset: 0, color: "#2378f7" },
							{ offset: 0.7, color: "#2378f7" },
							{ offset: 1, color: "#83bff6" },
						]),
					},
				},
				markLine: {
					data: [
						{
							name: "k",
							xAxis: K,
							lineStyle: {
								color: "red",
								type: "dotted",
								width: 2,
							},
							symbol: ["none", "arrow"],
							symbolSize: [8, 14],
							label: {
								show: true,
								formatter: "k",
								color: "red",
							},
						},
					],
				},
			},
		],
		animationEasing: "elasticOut",
		animationDelayUpdate: function (idx) {
			return idx * 5;
		},
	};

	return (
		<ReactEcharts
			option={option}
			style={{
				width: "100%",
				height: "70vh",
				padding: "20px",
			}}
			className="echart"
		/>
	);
};

export default KAnonmymisedEChart;

import ReactEcharts from "echarts-for-react";

export interface DPKmeansScatterProps {
	/** Axis names, in order: attributes[0] is x, attributes[1] is y. */
	attributes: string[];
	/** One [x, y] pair per cluster. */
	centroids: number[][];
	/** Approximate records per cluster, used to size each marker. */
	clusterWeights?: number[];
	title?: string;
}

const MIN_SYMBOL = 18;
const MAX_SYMBOL = 46;

const formatCoordinate = (value: number) =>
	Number(value).toLocaleString(undefined, {
		maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 1,
	});

/**
 * The cluster centroids, plotted against each other.
 *
 * Drawn from the numbers in the result rather than from the engine's own PNG,
 * for the same reason the mean and histogram views are: an ECharts series gets
 * hover values, honours the app's theme, and scales with the container, where an
 * image gets none of that. The engine's grid plot is still shown as an image
 * beside it, because per-bin counts are not in the response and cannot be
 * redrawn here.
 *
 * Marker area carries cluster weight. It is deliberately area rather than
 * radius: radius exaggerates differences by squaring them, and these weights are
 * noisy enough already.
 */
const DPKmeansScatter = ({
	attributes,
	centroids,
	clusterWeights,
	title,
}: DPKmeansScatterProps) => {
	const [xName, yName] = [attributes?.[0] ?? "x", attributes?.[1] ?? "y"];
	const weights = clusterWeights ?? [];
	const maxWeight = Math.max(...weights.map((w) => Math.abs(w)), 0);

	const symbolSize = (index: number) => {
		const weight = Math.abs(weights[index] ?? 0);
		if (!maxWeight || !weight) return MIN_SYMBOL;
		// Area ∝ weight, so the radius follows the square root.
		return MIN_SYMBOL + (MAX_SYMBOL - MIN_SYMBOL) * Math.sqrt(weight / maxWeight);
	};

	const data = (centroids ?? []).map((point, index) => ({
		value: [point?.[0], point?.[1]],
		name: `Cluster ${index}`,
		symbolSize: symbolSize(index),
		itemStyle: { opacity: 0.85 },
	}));

	const option: echarts.EChartsOption = {
		title: { text: title ?? "Clusters", left: "center" },
		tooltip: {
			trigger: "item",
			formatter: (params: any) => {
				const index = params.dataIndex;
				const weight = weights[index];
				const lines = [
					`<strong>${params.name}</strong>`,
					`${xName}: ${formatCoordinate(params.value[0])}`,
					`${yName}: ${formatCoordinate(params.value[1])}`,
				];
				if (weight !== undefined) {
					lines.push(
						`Approx. records: ${Math.round(weight).toLocaleString()}`
					);
				}
				return lines.join("<br/>");
			},
		},
		grid: { left: "3%", right: "6%", bottom: "3%", containLabel: true },
		xAxis: {
			type: "value",
			name: xName,
			nameLocation: "middle",
			nameGap: 28,
			scale: true,
		},
		yAxis: { type: "value", name: yName, scale: true },
		series: [
			{
				name: "Centroid",
				type: "scatter",
				data,
				label: {
					show: true,
					formatter: (params: any) => String(params.dataIndex),
					color: "#fff",
					fontWeight: "bold",
					fontSize: 11,
				},
				itemStyle: { color: "#4f46e5" },
				emphasis: { focus: "series" },
			},
		],
	};

	return (
		<ReactEcharts
			option={option}
			style={{ width: "100%", height: "380px" }}
			opts={{ renderer: "canvas" }}
		/>
	);
};

export default DPKmeansScatter;

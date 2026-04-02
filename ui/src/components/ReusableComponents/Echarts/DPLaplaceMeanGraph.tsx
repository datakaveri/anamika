import ReactEcharts from "echarts-for-react";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import { laplacePdf, computeLiveNoisy } from "@/utils/laplacePdf";

interface DPLaplaceMeanGraphProps {
	trueMean: number;
	dpMean: number;
	sensitivity: number;
	epsilon0: number;
	liveNoisyValue?: number;
	metricLabel?: string;
	trueSeriesLabel?: string;
	dpSeriesLabel?: string;
	liveSeriesLabel?: string;
}

const N_POINTS = 600;
/** Padding in scale units (b) beyond the data span for a clear view */
const PADDING_SCALE = 4;

const DPLaplaceMeanGraph = ({
	trueMean,
	dpMean,
	sensitivity,
	epsilon0,
	liveNoisyValue,
	metricLabel = "Mean",
	trueSeriesLabel = "True mean/count",
	dpSeriesLabel = "Computed mean/count (config epsilon)",
	liveSeriesLabel = "Live noisy mean/count",
}: DPLaplaceMeanGraphProps) => {
	const epsilon = useSelector((state: RootState) => state.epsilonSlider.value);

	const b = Math.max(1e-12, sensitivity / Math.max(1e-6, epsilon));
	const liveNoisy =
		liveNoisyValue ??
		computeLiveNoisy(trueMean, dpMean, sensitivity, epsilon0, epsilon);
	const yTop = laplacePdf(trueMean, trueMean, b);

	// Dynamic X-axis: span of true/dp/live means ± padding based on scale (b)
	const dataMin = Math.min(trueMean, dpMean, liveNoisy);
	const dataMax = Math.max(trueMean, dpMean, liveNoisy);
	const padding = Math.max(b * PADDING_SCALE, (dataMax - dataMin) * 0.2, 0.5);
	const xMin = dataMin - padding;
	const xMax = dataMax + padding;

	const xValues: number[] = [];
	const yValues: number[] = [];
	for (let i = 0; i < N_POINTS; i++) {
		const x = xMin + (xMax - xMin) * (i / (N_POINTS - 1));
		xValues.push(x);
		yValues.push(laplacePdf(x, trueMean, b));
	}

	const pdfData = xValues.map((x, i) => [x, yValues[i]]);

	const option: echarts.EChartsOption = {
		title: {
			text: `Laplace PDF with True and Noisy ${metricLabel}s`,
			left: "center",
		},
		tooltip: {
			trigger: "axis",
			formatter: (params: unknown) => {
				const p = params as Array<{ data: [number, number] }>;
				return p[0]?.data
					? `<b>X:</b> ${p[0].data[0].toFixed(4)}<br/><b>Density:</b> ${p[0].data[1].toFixed(6)}`
					: "";
			},
		},
		legend: {
			orient: "horizontal",
			bottom: 0,
			icon: "roundRect",
			itemWidth: 20,
			itemHeight: 3,
		},
		grid: {
			left: "12%",
			right: "8%",
			bottom: "15%",
			top: "15%",
			containLabel: true,
		},
		xAxis: {
			type: "value",
			name: `${metricLabel} value`,
			splitLine: { show: false },
			min: xMin,
			max: xMax,
		},
		yAxis: {
			type: "value",
			name: "Probability Density",
			splitLine: { show: false },
		},
		series: [
			{
				name: "Laplace PDF",
				data: pdfData,
				type: "line",
				color: "#3f51b5",
				smooth: true,
				showSymbol: false,
				lineStyle: { width: 2 },
			},
			{
				name: trueSeriesLabel,
				data: [
					[trueMean, 0],
					[trueMean, yTop],
				],
				type: "line",
				color: "#1b5e20",
				symbol: "none",
				lineStyle: { width: 3, color: "#1b5e20" },
			},
			{
				name: dpSeriesLabel,
				data: [
					[dpMean, 0],
					[dpMean, yTop],
				],
				type: "line",
				color: "#d32f2f",
				symbol: "none",
				lineStyle: { width: 3, color: "#d32f2f" },
			},
			{
				name: liveSeriesLabel,
				data: [
					[liveNoisy, 0],
					[liveNoisy, yTop],
				],
				type: "line",
				color: "#455a64",
				symbol: "none",
				lineStyle: { width: 2, color: "#455a64", type: "dotted" },
			},
		],
	};

	return (
		<ReactEcharts
			option={option}
			style={{ width: "100%", height: "520px" }}
			opts={{ renderer: "canvas" }}
		/>
	);
};

export default DPLaplaceMeanGraph;

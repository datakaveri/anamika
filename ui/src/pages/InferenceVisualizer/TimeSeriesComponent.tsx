import { getRunInference } from "@/store/getInference/getInferenceSlice";
import ReactEcharts from "echarts-for-react";
import { useSelector } from "react-redux";

const TimeSeriesComponent = () => {
	const getInferenceResponse = useSelector(getRunInference);

	const epsilon = Object.keys(getInferenceResponse.epsVsMae);

	const xAxisNumber: number[] = epsilon.map(Number).sort((a, b) => a - b);
	const seriesData: number[][] = [];

	xAxisNumber.map((element) => {
		if (Number.isInteger(element)) {
			seriesData.push([
				element,
				getInferenceResponse.epsVsMae[`${element}.0`],
			]);
		} else {
			seriesData.push([element, getInferenceResponse.epsVsMae[element]]);
		}
	});

	console.log(seriesData);

	const option: echarts.EChartsOption = {
		xAxis: {
			// type: "value",
			// data: xAxisNumber,
		},
		yAxis: {
			// type: "value",
		},
		title: {
			text: "Epsilon vs Mean Absolute Error Graph",
		},
		tooltip: {
			trigger: "axis",
		},
		series: [
			{
				data: seriesData,
				type: "line",
				showSymbol: false,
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
				}}
				className="echart"
			/>
		</div>
	);
};

export default TimeSeriesComponent;

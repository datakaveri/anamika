import { getRunInference } from "@/store/getInference/getInferenceSlice";
import ReactEcharts from "echarts-for-react";
import { useSelector } from "react-redux";

const TimeSeriesComponent = () => {
	const getInferenceResponse = useSelector(getRunInference);

	const xAxis = Object.keys(getInferenceResponse.EpsVSMAE_mean);
	const yAxis = Object.values(getInferenceResponse.EpsVSMAE_mean);

	const option: echarts.EChartsOption = {
		xAxis: {
			type: "category",
			data: xAxis,
		},
		yAxis: {
			type: "value",
		},
		series: [
			{
				data: yAxis,
				type: "line",
				smooth: true,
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

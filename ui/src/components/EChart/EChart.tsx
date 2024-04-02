import ReactEcharts from "echarts-for-react";
import {
	getPipelineResponse,
	getPipelineStatus,
} from "../../store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";

const EChart = () => {
	const pipelineResponse = useSelector(getPipelineResponse);
	const pipelineResponseStatus = useSelector(getPipelineStatus);

	const option: echarts.EChartsOption = {
		tooltip: {
			trigger: "axis",
			axisPointer: {
				type: "shadow",
			},
		},
		// grid: {
		// 	left: "3%",
		// 	right: "4%",
		// 	bottom: "3%",
		// 	containLabel: true,
		// },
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
		xAxis: [
			{
				type: "category",
				data: Object.keys(pipelineResponse.data["Noisy Count"]),
				// axisTick: {
				// 	alignWithLabel: true,
				// },
			},
		],
		yAxis: [
			{
				type: "value",
			},
		],
		series: [
			{
				name: "Direct",
				type: "bar",
				barWidth: "60%",
				data: Object.values(pipelineResponse.data["Noisy Count"]),
			},
		],
	};

	return (
		<>
			<ReactEcharts
				option={option}
				style={{
					height: "300px",
					width: "600px",
				}}
				className="echart"
			/>
		</>
	);
};

export default EChart;

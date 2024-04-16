import ReactEcharts from "echarts-for-react";
import { getPipelineResponse } from "../../store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";
import { RootState } from "../../store/store";

const EChartComponentUpdated = () => {
	const pipelineResponse = useSelector(getPipelineResponse);
	const timeValue = useSelector((state: RootState) => state.timeSlider.value);

	const pins: string[] = [];
	const positivityRatios: number[] = [];
	const noisyPositivityRatios: number[] = [];

	pipelineResponse.data[timeValue].data.map((el) => {
		pins.push(el["PIN Code"]);
		positivityRatios.push(el["Positivity Ratio"][0]);
		noisyPositivityRatios.push(
			el["Noisy Positivity Ratio"][0] - el["Positivity Ratio"][0]
		);
	});

	const option: echarts.EChartsOption = {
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
				name: "Noisy Value",
				type: "bar",
				stack: "Ad",
				emphasis: {
					focus: "series",
				},
				data: noisyPositivityRatios,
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
			<center>
				<span>
					Epsilon -{" "}
					{pipelineResponse.data[timeValue].epsilon.toFixed(2)}
				</span>
			</center>
		</>
	);
};

export default EChartComponentUpdated;

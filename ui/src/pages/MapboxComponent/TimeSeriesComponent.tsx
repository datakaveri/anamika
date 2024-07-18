import ReactEcharts from "echarts-for-react";

interface Props {
	xAxis: number[];
	yAxis: number[];
}

const TimeseriesComponent = ({ xAxis, yAxis }: Props) => {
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
					transform: "scale(1)",
					// width: "700px",
					// height: "500px",
				}}
				className="echart"
			/>
		</div>
	);
};

export default TimeseriesComponent;

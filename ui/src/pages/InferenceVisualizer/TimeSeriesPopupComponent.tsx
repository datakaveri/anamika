import ReactEcharts from "echarts-for-react";

interface Props {
	xAxis: number[];
	yAxis: number[];
}

const TimeSeriesPopupComponent = ({ xAxis, yAxis }: Props) => {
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
					width: "500px",
					height: "500px",
				}}
				className="echart"
			/>
		</div>
	);
};

export default TimeSeriesPopupComponent;

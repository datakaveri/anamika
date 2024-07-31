import ReactEcharts from "echarts-for-react";

interface Props {
	data: object;
}

const TimeSeriesPopupComponent = ({ data }: Props) => {
	const epsilon = Object.keys(data);

	const xAxisNumber: number[] = epsilon.map(Number).sort((a, b) => a - b);
	const seriesData: number[][] = [];

	xAxisNumber.map((element) => {
		if (Number.isInteger(element)) {
			seriesData.push([element, data[`${element}.0`]]);
		} else {
			seriesData.push([element, data[element]]);
		}
	});

	const option: echarts.EChartsOption = {
		xAxis: {},
		yAxis: {},
		series: [
			{
				data: seriesData,
				type: "line",
				smooth: true,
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
					height: "300px",
				}}
				className="echart"
			/>
		</div>
	);
};

export default TimeSeriesPopupComponent;

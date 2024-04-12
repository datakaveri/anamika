import ReactEcharts from "echarts-for-react";

const EChartComponentUpdated = () => {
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
				data: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
			},
		],
		yAxis: [
			{
				type: "value",
			},
		],
		series: [
			{
				name: "Email",
				type: "bar",
				stack: "Ad",
				emphasis: {
					focus: "series",
				},
				data: [120, 132, 101, 134, 90, 230, 210],
			},
			{
				name: "Union Ads",
				type: "bar",
				stack: "Ad",
				emphasis: {
					focus: "series",
				},
				data: [220, 182, 191, 234, 290, 330, 310],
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
		</>
	);
};

export default EChartComponentUpdated;

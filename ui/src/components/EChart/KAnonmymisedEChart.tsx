import ReactEcharts from "echarts-for-react";
import { getPipelineResponse } from "../../store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";

const KAnonmymisedEChart = () => {
	const pipelineResponse = useSelector(getPipelineResponse);

	const data2 = [];
	const keys = Object.keys(pipelineResponse.users_per_bin);
	const values = Object.values(pipelineResponse.users_per_bin);

	values.map((el, index) => {
		data2.push([...keys[index].match(/\d+/g), el, keys[index]]);
	});

	data2.map(function (item, index) {
		return {
			value: item,
		};
	});

	const option: echarts.EChartsOption = {
		title: {
			text: "Users Per Bin",
			left: "center",
		},
		tooltip: {},
		xAxis: {
			scale: true,
		},
		yAxis: {},
		series: [
			{
				type: "custom",
				renderItem: function (params, api) {
					const yValue = api.value(2);
					const start = api.coord([api.value(0), yValue]);
					const size = api.size([
						api.value(1) - api.value(0),
						yValue,
					]);
					const style = api.style();
					return {
						type: "rect",
						shape: {
							x: start[0],
							y: start[1],
							width: size[0],
							height: size[1],
						},
						style: style,
					};
				},
				label: {
					show: true,
					position: "top",
				},
				dimensions: ["from", "to", "value"],
				encode: {
					x: [0, 1],
					y: 2,
					tooltip: [0, 1, 2],
					itemName: 3,
				},
				data: data2,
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

export default KAnonmymisedEChart;

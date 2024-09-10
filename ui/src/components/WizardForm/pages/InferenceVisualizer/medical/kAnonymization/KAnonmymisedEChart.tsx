// /* eslint-disable @typescript-eslint/no-explicit-any */
// /* eslint-disable @typescript-eslint/ban-ts-comment */
// //

// import ReactEcharts from "echarts-for-react";
// import data from "@/assets/PipelineOutput/Download_JSON_inference_for_a_dataset-1722590867920.json";
// import { useDispatch, useSelector } from "react-redux";
// import {
// 	getPipelineResponse,
// 	getPipelineStatus,
// 	runPipeline,
// } from "@/store/pipeline/pipelineSlice";
// import { useEffect } from "react";

// function extractNumbers(interval: string): number[] {
// 	// Regular expression to capture the numeric values
// 	const regex = /-?\d*\.?\d+/g;
// 	const matches = interval.match(regex);

// 	if (!matches || matches.length !== 2) {
// 		throw new Error("Invalid interval format");
// 	}

// 	// Convert the captured strings to numbers
// 	const lowerBound = parseFloat(matches[0]);
// 	const upperBound = parseFloat(matches[1]);

// 	return [lowerBound, upperBound];
// }

// const KAnonmymisedEChart = () => {
// 	const data2: any[][] = [];
// 	const keys = [];
// 	const values = [];

// 	const dispatch = useDispatch();
// 	const pipelineStatus = useSelector(getPipelineStatus);
// 	const pipelineResponse = useSelector(getPipelineResponse);

// 	useEffect(() => {
// 		const config = {
// 			operations: ["suppress", "pseudonymize", "k_anonymize"],
// 			dataset_name: "Medical_Data_new.csv",
// 			data_type: "medical",
// 			medical: {
// 				suppress: ["Date of Birth", "Address"],
// 				pseudonymize: ["Name", "Patient ID"],
// 				generalize: ["Age", "PIN Code", "Height", "Weight"],
// 				insensitive_columns: [
// 					"S.No",
// 					"Patient ID",
// 					"Name",
// 					"Gender",
// 					"Test Result",
// 					"Blood Pressure",
// 				],

// 				k_anonymize: {
// 					k: 50,
// 				},
// 				allow_record_suppression: "True",
// 			},
// 		};
// 		dispatch(runPipeline(config));
// 	}, [dispatch]);

// 	// const keys = Object.keys(pipelineResponse.users_per_bin);
// 	// const values = Object.values(pipelineResponse.users_per_bin);

// 	data.userCounts.map((userCount) => {
// 		keys.push(userCount["Age Bin"]);
// 		values.push(userCount["Count"]);
// 	});

// 	values.map((el, index) => {
// 		data2.push([...extractNumbers(keys[index]), el, keys[index]]);
// 	});

// 	data2.map(function (item, index) {
// 		return {
// 			value: item,
// 		};
// 	});

// 	const option: echarts.EChartsOption = {
// 		title: {
// 			text: "Users Per Bin",
// 			left: "center",
// 		},
// 		tooltip: {},
// 		toolbox: {
// 			left: "80%",
// 			feature: {
// 				saveAsImage: {},
// 				dataView: {},
// 				magicType: {
// 					type: ["line", "bar"],
// 				},
// 			},
// 		},
// 		grid: {
// 			top: "10%",
// 			left: "8%",
// 			right: "4%",
// 			bottom: "10%",
// 		},
// 		xAxis: {
// 			scale: true,
// 			min: 0,
// 		},
// 		yAxis: {},
// 		legend: {},
// 		series: [
// 			{
// 				type: "custom",
// 				renderItem: function (params, api) {
// 					const yValue = api.value(2);
// 					const start = api.coord([api.value(0), yValue]);
// 					const size = api.size([
// 						api.value(1) - api.value(0),
// 						yValue,
// 					]);
// 					const style = api.style();
// 					return {
// 						type: "rect",
// 						shape: {
// 							x: start[0],
// 							y: start[1],
// 							width: size[0],
// 							height: size[1],
// 						},
// 						style: style,
// 					};
// 				},
// 				label: {
// 					show: false,
// 					position: "top",
// 				},
// 				dimensions: ["from", "to", "value"],
// 				encode: {
// 					x: [0, 1],
// 					y: 2,
// 					tooltip: [0, 1, 2],
// 					itemName: 3,
// 				},
// 				data: data2,
// 			},
// 		],
// 		graphic: [
// 			{
// 				type: "text",
// 				z: 100,
// 				left: "center",
// 				top: "95%",
// 				style: {
// 					fill: "#333",
// 					width: 220,
// 					overflow: "break",
// 					text: `Bins`,
// 					font: "bold 20px",
// 				},
// 			},
// 			{
// 				type: "text",
// 				rotation: 1.5706,
// 				z: 100,
// 				left: "0.7%",
// 				top: "middle",
// 				style: {
// 					fill: "#333",
// 					width: 220,
// 					overflow: "break",
// 					text: "No. of Users",
// 					font: "bold 18px",
// 				},
// 			},
// 		],
// 	};

// 	return (
// 		<>
// 			<ReactEcharts
// 				option={option}
// 				style={{
// 					width: "100%",
// 					height: "70vh",
// 					padding: "20px",
// 				}}
// 				className="echart"
// 			/>
// 		</>
// 	);
// };

// export default KAnonmymisedEChart;

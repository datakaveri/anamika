/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/ban-ts-comment */
//

import ReactEcharts from "echarts-for-react";
import { useSelector } from "react-redux";
import {
	getPipelineResponse,
	getPipelineStatus,
} from "@/store/pipeline/pipelineSlice";
import { EChartsOption, graphic } from "echarts";
import { useContext } from "react";
import { FormValuesContext } from "@/components/WizardForm";

const KAnonmymisedEChart = () => {
	const keys = [];
	const values = [];

	const formValues = useContext(FormValuesContext);

	for (let i = 0; i < formValues[formValues.data_type].k_anonymize.k; i++) {
		keys.push(i);
		values.push(0);
	}

	const pipelineStatus = useSelector(getPipelineStatus);
	const pipelineResponse = useSelector(getPipelineResponse);

	if (pipelineStatus === "succeeded") {
		console.log(pipelineResponse);
	}

	if (pipelineStatus === "succeeded") {
		const response = pipelineResponse.message[0].size_distribution;
		Object.keys(response).map((key) => {
			keys.push(key);
			values.push(response[key]);
		});
	}

	const option: EChartsOption =
		pipelineStatus === "succeeded"
			? {
					toolbox: {
						left: "78%",
						feature: {
							dataView: { show: true, readOnly: false },
							restore: { show: true },
							saveAsImage: { show: true },
						},
					},
					xAxis: {
						name: "Size of Equivalence Class",
						nameLocation: "middle",
						nameTextStyle: {
							padding: 10,
							fontSize: 15,
						},
						type: "category",
						data: keys,
					},
					yAxis: {
						nameTextStyle: {
							padding: 10,
							fontSize: 15,
						},
						name: "Number of Equivalence Classes",
						nameLocation: "middle",
						type: "value",
					},
					dataZoom: [
						{
							type: "inside",
						},
					],

					tooltip: {},
					title: {
						text: "Equivalence Class Size Distribution",
						left: "center",
					},
					series: [
						{
							name: "Size Distribution",
							data: values,
							type: "bar",
							animationDelay: function (idx) {
								return idx * 10;
							},
							itemStyle: {
								color: new graphic.LinearGradient(0, 0, 0, 1, [
									{ offset: 0, color: "#83bff6" },
									{ offset: 0.5, color: "#188df0" },
									{ offset: 1, color: "#188df0" },
								]),
							},
							emphasis: {
								itemStyle: {
									color: new graphic.LinearGradient(
										0,
										0,
										0,
										1,
										[
											{ offset: 0, color: "#2378f7" },
											{ offset: 0.7, color: "#2378f7" },
											{ offset: 1, color: "#83bff6" },
										],
									),
								},
							},
							markLine: {
								data: [
									{
										name: "k",
										xAxis: formValues[formValues.data_type]
											.k_anonymize.k,
										lineStyle: {
											color: "red",
										},
										symbol: "none",
									},
								],
							},
						},
					],
					animationEasing: "elasticOut",
					animationDelayUpdate: function (idx) {
						return idx * 5;
					},
			  }
			: {};

	return pipelineStatus == "succeeded" ? (
		<>
			<ReactEcharts
				option={option}
				style={{
					width: "100%",
					height: "70vh",
					padding: "20px",
				}}
				className="echart"
			/>
		</>
	) : null;
};

export default KAnonmymisedEChart;

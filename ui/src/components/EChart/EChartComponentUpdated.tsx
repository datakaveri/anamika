/* eslint-disable @typescript-eslint/no-explicit-any */
import { useContext } from "react";
import ReactEcharts from "echarts-for-react";
import { getPipelineResponse } from "@/store/pipeline/pipelineSlice";
import { useDispatch, useSelector } from "react-redux";
import { FormValuesContext } from "@/components/WizardForm";
import { Typography, Slider } from "@mui/material";
import "./styles.scss";
import { incrementByAmount } from "@/store/counter/counterSlice";
import CustomButton from "../CustomButton/CustomButton";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import { setEpsilonValue } from "@/store/epsilonSlider/epsilonSliderSlice";
import { RootState } from "@/store/store";

const EChartComponentUpdated = () => {
	const pipelineResponse = useSelector(getPipelineResponse);
	const values: any = useContext(FormValuesContext);
	const epsilonValue = useSelector(
		(state: RootState) => state.epsilonSlider.value,
	);
	const dispatch = useDispatch();

	// Early return to avoid rendering below code without pipelineResponse
	if (!pipelineResponse) {
		return <div>Loading...</div>;
	}

	// Pin codes and count data extraction
	const pins: string[] = [];
	const trueCounts: number[] = [];
	const noisyCounts: number[] = [];

	function log10(x: number): number {
		return Math.log10(x);
	}

	function pow10(x: number): number {
		return Math.pow(10, x);
	}

	function valueLabelFormat(value: number): string {
		return value.toFixed(3);
	}

	const epsilonMarks = [
		0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20,
		50, 100,
	].map((mark) => {
		return {
			value: log10(mark),
		};
	});

	const handleEpsilonChange = (_: Event, newValue: number | number[]) => {
		const selectedEpsilon = pow10(newValue as number);
		dispatch(setEpsilonValue(selectedEpsilon));
	};

	let epsilon;
	if (epsilonValue < 0.01) epsilon = epsilonValue.toFixed(3);
	else if (epsilonValue < 0.1) epsilon = epsilonValue.toFixed(2);
	else epsilon = epsilonValue.toFixed(1);
	Object.entries(pipelineResponse.anonymised_output).forEach(
		([attributes, data]: any) => {
			pins.push(attributes);
			trueCounts.push(
				data[
					`${values.medical.differential_privacy.dp_query} of ${values.medical.differential_privacy.dp_output_attribute}`
				],
			);

			noisyCounts.push(
				pipelineResponse.noise_vector[epsilon.toString()][attributes],
			);
		},
	);

	// Chart options for True Count and Noisy Count vs Pincode
	const option: echarts.EChartsOption = {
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
				name: "True Count",
				type: "bar",
				emphasis: {
					focus: "series",
				},
				data: trueCounts,
			},
			{
				name: "Noisy Count",
				type: "bar",
				emphasis: {
					focus: "series",
				},
				data: noisyCounts,
			},
		],
		graphic: [
			{
				type: "text",
				z: 100,
				left: "center",
				top: "bottom",
				style: {
					fill: "#333",
					width: 220,
					overflow: "break",
					text: `${values.medical.differential_privacy.dp_aggregate_attribute}`,
					font: "15px Microsoft YaHei",
				},
			},
			{
				type: "text",
				rotation: 1.5706,
				z: 100,
				left: "1%",
				top: "middle",
				style: {
					fill: "#333",
					width: 220,
					overflow: "break",
					text: `${values.medical.differential_privacy.dp_query} of ${values.medical.differential_privacy.dp_output_attribute}`,
					font: "18px Microsoft YaHei",
				},
			},
		],
	};
	return (
		<>
			<div
				style={{
					width: "100%",
					display: "flex",
					justifyContent: "center",
				}}
			>
				<ReactEcharts
					option={option}
					style={{ height: "500px", width: "800px" }}
				/>
			</div>

			<Typography
				variant="h5"
				style={{ textAlign: "left", marginLeft: "10%" }}
			>
				Epsilon
			</Typography>
			<div
				style={{
					display: "flex",
					justifyContent: "center",
					margin: "auto",
					width: "90%",
				}}
			>
				<Slider
					value={log10(epsilonValue)}
					min={log10(0.001)}
					max={log10(100)}
					step={null}
					marks={epsilonMarks}
					scale={pow10}
					valueLabelFormat={(value) => valueLabelFormat(value)}
					onChange={handleEpsilonChange}
					valueLabelDisplay="auto"
				/>
			</div>

			<div className="buttons">
				<CustomButton
					startIcon={<ArrowBackIcon />}
					onClick={() => {
						dispatch(incrementByAmount(5));
					}}
				>
					Previous
				</CustomButton>
			</div>
		</>
	);
};

export default EChartComponentUpdated;

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useContext, useEffect } from "react";
import { FormValuesContext } from "@/components/pages";
import { Grid, Typography } from "@mui/material";
import {
	getPipelineStatus,
	getPipelineResponse,
} from "@/store/pipeline/pipelineSlice";
import { getRunDatasetResponse, runGetDataset } from "@/store/getDataset/getDatasetSlice";
import { useDispatch, useSelector } from "react-redux";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
import TimeSeriesGraph from "@/components/ReusableComponents/Echarts/TimeSeriesGraph";
import KAnonmymisedEChart from "@/components/ReusableComponents/Echarts/K-AnonGraph";
import EChartComponentUpdated from "@/components/ReusableComponents/Echarts/MedicalDPGraph";
import MapboxComponent from "@/components/ReusableComponents/MapComponent/MapboxComponent";

const Panel = () => {
	const values: any = useContext(FormValuesContext);

	const pipelineStatus = useSelector(getPipelineStatus);
	const pipelineResponse = useSelector(getPipelineResponse);
	const datasetResponse = useSelector(getRunDatasetResponse);

	const data = pipelineResponse
		? pipelineResponse.epsilon_vs_averaged_error
			? pipelineResponse.epsilon_vs_averaged_error
			: pipelineResponse.epsilon_vs_error
			? pipelineResponse.epsilon_vs_error
			: null
		: null;

	const choices = [values["data_type"], values["operations"]];

	const dispatch = useDispatch();

	useEffect(() => {
		dispatch(runGetDataset(values.dataset_name));
	}, [dispatch, values.dataset_name]);

	switch (choices.toString()) {
		case ["spatioTemporal", ["dp"]].toString(): {
			return (
				<>
					{pipelineStatus === "succeeded" && (
						<Grid container spacing={2} justifyContent="center">
							<Grid item xs={12} md={6}>
								<MapboxComponent
									data={pipelineResponse.anonymised_output}
								/>
							</Grid>
							<Grid item xs={12} md={6}>
								<TimeSeriesGraph
									data={data}
									mode="full"
									title="Epsilon vs Mean Absolute Error Graph"
									showToolbox
								/>
							</Grid>
						</Grid>
					)}
				</>
			);
		}

		case ["medical", ["dp"]].toString(): {
			return (
				<>
					{pipelineStatus === "succeeded" && (
						<Grid container spacing={2} justifyContent="center">
							<Grid item xs={12} md={6}>
								<EChartComponentUpdated
									anonymisedOutput={
										pipelineResponse.anonymised_output
									}
									noiseVector={pipelineResponse.noise_vector}
								/>
							</Grid>
						</Grid>
					)}
				</>
			);
		}

		case [
			"medical",
			["suppress", "pseudonymize", "k_anonymize"],
		].toString():
			return (
				<>
					<Grid container spacing={2} justifyContent="center">
						<Grid item xs={12} md={6}>
							<DataTable
								dataObject={
									pipelineResponse.message[1]
										.anonymized_output
								}
							/>
						</Grid>
						<Grid item xs={12} md={6}>
							<KAnonmymisedEChart
								data={
									pipelineResponse.message[0]
										.size_distribution
								}
								K={values.medical.k_anonymize.k}
							/>
						</Grid>
					</Grid>
				</>
			);

		case [
			"spatioTemporal",
			["suppress", "pseudonymize", "k_anonymize"],
		].toString():
			return (
				<>
					<Grid container spacing={2} justifyContent="center">
						<Grid item xs={12} md={6}>
							<DataTable
								dataObject={
									pipelineResponse.message[1]
										.anonymized_output
								}
							/>
						</Grid>
						<Grid item xs={12} md={6}>
							<KAnonmymisedEChart
								data={
									pipelineResponse.message[0]
										.size_distribution
								}
								K={values.spatioTemporal.k_anonymize.k}
							/>
						</Grid>
					</Grid>
				</>
			);

		case ["medical", ["suppress", "pseudonymize", "k_anonymize", "chunking"]].toString(): {
			return (
				<>
					<Grid container spacing={4}>
						<Grid item xs={12} md={6}>
							<DataTable dataObject={datasetResponse} />
						</Grid>
						<Grid item xs={12} md={6}>
							<DataTable
								dataObject={
									pipelineResponse.anonymised_output
								}
							/>
						</Grid>
					</Grid>
				</>
			);
		}

		default: {
			return <></>;
		}
	}
};

export default Panel;

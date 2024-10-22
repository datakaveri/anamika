/* eslint-disable @typescript-eslint/no-explicit-any */
import { useContext } from "react";
import { FormValuesContext } from "../..";
import { Grid } from "@mui/material";
import MapboxComponent from "./spatioTemporal/mean/MapboxComponent";
import {
	getPipelineStatus,
	getPipelineResponse,
} from "@/store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";
import { DataTable } from "./medical/kAnonymization/DataTable";
import TimeSeriesGraph from "@/components/Echarts/TimeSeriesGraph";
import KAnonmymisedEChart from "@/components/Echarts/K-AnonGraph";

const Panel = () => {
	const values: any = useContext(FormValuesContext);

	const pipelineStatus = useSelector(getPipelineStatus);
	const pipelineResponse = useSelector(getPipelineResponse);

	const data = pipelineResponse
		? pipelineResponse.epsilon_vs_averaged_error
			? pipelineResponse.epsilon_vs_averaged_error
			: pipelineResponse.epsilon_vs_error
				? pipelineResponse.epsilon_vs_error
				: null
		: null;

	const choices = [
		values["data_type"],
		values["operations"],
		values["data_type"] === "medical"
			? ""
			: values["spatioTemporal"]["differential_privacy"]["dp_query"],
	];

	switch (choices.toString()) {
		// TODO: Integrate count query for DP, spatioTemporal
		case ["spatioTemporal", ["dp"], "count"].toString(): {
			return (
				<>
					{pipelineStatus === "succeeded" && (
						<Grid container spacing={2} justifyContent="center">
							<Grid item xs={12} md={6}>
								<MapboxComponent />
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

		case ["spatioTemporal", ["dp"], "mean"].toString(): {
			{
				return (
					<>
						{pipelineStatus === "succeeded" && (
							<Grid container spacing={2} justifyContent="center">
								<Grid item xs={12} md={6}>
									<MapboxComponent />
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
		}
		// TODO: Integrate count query, mean query for medical
		// TODO: Integrate k-Anon for medical
		case [
			"medical",
			["suppress", "pseudonymize", "k_anonymize"],
			"",
		].toString():
			return (
				<>
					<Grid container spacing={2} justifyContent="center">
						<Grid item xs={12} md={6}>
							<DataTable />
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

		default: {
			return <></>;
		}
	}
};

export default Panel;

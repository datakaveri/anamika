/* eslint-disable @typescript-eslint/no-explicit-any */
import { useContext } from "react";
import { FormValuesContext } from "../..";
import { Grid } from "@mui/material";
import TimeSeriesComponent from "./spatioTemporal/mean/TimeSeriesComponent";
import MapboxComponent from "./spatioTemporal/mean/MapboxComponent";
import { getPipelineStatus } from "@/store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";

const Panel = () => {
	const values: any = useContext(FormValuesContext);

	const pipelineStatus = useSelector(getPipelineStatus);

	const choices = [
		values["data_type"],
		values["operations"],
		values["data_type"] === "medical"
			? values["medical"]["differential_privacy"]["dp_query"]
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
								<TimeSeriesComponent />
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
									<TimeSeriesComponent />
								</Grid>
							</Grid>
						)}
					</>
				);
			}
		}
		// TODO: Integrate count query, mean query for medical
		// TODO: Integrate k-Anon for medical
		default: {
			return <></>;
		}
	}
};

export default Panel;

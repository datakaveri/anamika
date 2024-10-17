/* eslint-disable @typescript-eslint/no-explicit-any */
import { useContext } from "react";
import { FormValuesContext } from "../..";
import { Grid } from "@mui/material";
import TimeSeriesComponent from "./spatioTemporal/mean/TimeSeriesComponent";
import MapboxComponent from "./spatioTemporal/mean/MapboxComponent";
import { getPipelineStatus } from "@/store/pipeline/pipelineSlice";
import { useSelector } from "react-redux";
import { DataTable } from "./medical/kAnonymization/DataTable";
import KAnonmymisedEChart from "./medical/kAnonymization/KAnonmymisedEChart";
import EChartComponentUpdated from "@/components/EChart/EChartComponentUpdated";

const Panel = () => {
	const values: any = useContext(FormValuesContext);

	const pipelineStatus = useSelector(getPipelineStatus);

	const choices = [values["data_type"], values["operations"]];

	switch (choices.toString()) {
		case ["spatioTemporal", ["dp"]].toString(): {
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

		case ["medical", ["dp"]].toString(): {
			return (
				<>
					{pipelineStatus === "succeeded" && (
						<Grid container spacing={2} justifyContent="center">
							<Grid item xs={12} md={6}>
								<EChartComponentUpdated />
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
							<DataTable />
						</Grid>
						<Grid item xs={12} md={6}>
							<KAnonmymisedEChart />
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
							<DataTable />
						</Grid>
						<Grid item xs={12} md={6}>
							<KAnonmymisedEChart />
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

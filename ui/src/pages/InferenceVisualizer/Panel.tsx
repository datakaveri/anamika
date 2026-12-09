import MapboxComponent from "./MapboxComponent";
import { Grid } from "@mui/material";
import { useSelector } from "react-redux";
import { getRunInferenceStatus } from "@/store/getInference/getInferenceSlice";
import TimeSeriesComponent from "./TimeSeriesComponent";
import { DataTable } from "./DataTable";
import KAnonmymisedEChart from "./KAnonmymisedEChart";
import { FormValuesContext } from ".";
import { useContext } from "react";
import EChartComponentUpdated from "./EChartComponentUpdated";

const Panel = () => {
	const values: any = useContext(FormValuesContext);
	const getInferenceStatus = useSelector(getRunInferenceStatus);

	const choices = [values["data_type"], values["operations"]];

	switch (choices.toString()) {
		case ["spatioTemporal", ["dp"]].toString(): {
			return (
				<>
					{getInferenceStatus === "succeeded" && (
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
					{getInferenceStatus === "succeeded" && (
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
		].toString(): {
			return (
				<>
					{getInferenceStatus === "succeeded" && (
						<Grid container spacing={2} justifyContent="center">
							<Grid item xs={12} md={6}>
								<DataTable />
							</Grid>
							<Grid item xs={12} md={6}>
								<KAnonmymisedEChart />
							</Grid>
						</Grid>
					)}
				</>
			);
		}

		case [
			"spatioTemporal",
			["suppress", "pseudonymize", "k_anonymize"],
		].toString(): {
			return (
				<>
					{getInferenceStatus === "succeeded" && (
						<Grid container spacing={2} justifyContent="center">
							<Grid item xs={12} md={6}>
								<DataTable />
							</Grid>
							<Grid item xs={12} md={6}>
								<KAnonmymisedEChart />
							</Grid>
						</Grid>
					)}
				</>
			);
		}

		default: {
			return <></>;
		}
	}
};

export default Panel;

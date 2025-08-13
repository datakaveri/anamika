/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Box, Grid, Tabs, Tab } from "@mui/material";
import { CustomTabPanel } from "@/components/ReusableComponents/components/CustomTabPanel";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
import KAnonmymisedEChart from "@/components/ReusableComponents/Echarts/K-AnonGraph";
import SKALDGraph from "@/components/ReusableComponents/Echarts/SKALDGraph";

interface Props {
	values: any;
	pipelineResponse: any;
	datasetResponse: any;
}

const ChunkingVisualizer = ({
	values,
	pipelineResponse,
	datasetResponse,
}: Props) => {
	const [tab, setTab] = useState(0);

	const anonymised = pipelineResponse?.anonymised_output ?? {};
	const sizeDistribution =
		pipelineResponse?.message?.[0]?.size_distribution ||
		anonymised?.size_distribution ||
		{};

	const isNonEmptyObjectArray = (x: any) =>
		Array.isArray(x) && x.length > 0 && typeof x[0] === "object";

	const tableDataSets = [
		datasetResponse,
		pipelineResponse?.chunked_output,
		pipelineResponse?.message?.[1]?.anonymized_output,
	].filter(isNonEmptyObjectArray);

	return (
		<>
			<Box sx={{ borderBottom: 1, borderColor: "divider", mb: 1 }}>
				<Tabs value={tab} onChange={(_e, v) => setTab(v)}>
					<Tab label="Tables" />
					<Tab label="Graphs" />
				</Tabs>
			</Box>

			<CustomTabPanel value={tab} index={0}>
				<Grid container spacing={2} direction="column">
					{tableDataSets.map((section: any, idx: number) => (
						<Grid item xs={12} key={idx}>
							<DataTable dataObject={section} />
						</Grid>
					))}
				</Grid>
			</CustomTabPanel>

			<CustomTabPanel value={tab} index={1}>
				<Grid container spacing={2} justifyContent="center">
					<Grid item xs={12} md={6}>
						<KAnonmymisedEChart
							data={sizeDistribution}
							K={values?.medical?.k_anonymize?.k ?? 0}
						/>
					</Grid>
					<Grid item xs={12} md={6}>
						<Grid container spacing={2} direction="column">
							<Grid item xs={12}>
								<SKALDGraph
									values={[
										anonymised?.lowest_dm_star ?? 0,
										anonymised?.arx_dm_star ?? 0,
									]}
									labels={["lowest_dm_star", "arx_dm_star"]}
									title="DM* Cost Comparison"
								/>
							</Grid>
							<Grid item xs={12}>
								<SKALDGraph
									values={[
										anonymised?.num_eq_classes ?? 0,
										anonymised?.arx_eq_classes ?? 0,
									]}
									labels={[
										"num_eq_classes",
										"arx_eq_classes",
									]}
									title="Equivalence Classes Comparison"
								/>
							</Grid>
						</Grid>
					</Grid>
				</Grid>
			</CustomTabPanel>
		</>
	);
};

export default ChunkingVisualizer;

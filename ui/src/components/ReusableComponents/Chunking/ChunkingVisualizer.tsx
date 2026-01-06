/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Box, Grid, Tabs, Tab, Typography } from "@mui/material";
import { CustomTabPanel } from "@/components/ReusableComponents/components/CustomTabPanel";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
import KAnonmymisedEChart from "@/components/ReusableComponents/Echarts/K-AnonGraph";
import SKALDGraph from "@/components/ReusableComponents/Echarts/SKALDGraph";

interface Props {
	values: any;
	pipelineResponse: any;
}

const ChunkingVisualizer = ({ values, pipelineResponse }: Props) => {
	const [tab, setTab] = useState(0);
	const isNonEmptyObjectArray = (x: any) =>
		Array.isArray(x) && x.length > 0 && typeof x[0] === "object";

	const tableDataSets = [
		{title: "SKALD Output", data: pipelineResponse?.anonymised_output},
		{title: "ARX Output", data: pipelineResponse?.arx_output_json?.message},
		{title: "Actual Data", data: pipelineResponse?.first_chunk_data},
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
							<Typography variant="h6">{section.title}</Typography>
							<DataTable
								dataObject={section.data}
								numberOfRows={2}
							 />
						</Grid>
					))}
				</Grid>
			</CustomTabPanel>

			<CustomTabPanel value={tab} index={1}>
				<Grid container spacing={2} justifyContent="center">
					<Grid item xs={12} md={6}>
						<KAnonmymisedEChart
							data={pipelineResponse?.eq_class_stats}
							K={values?.medical?.k_anonymize?.k}
						/>
					</Grid>
					<Grid item xs={12} md={6}>
						<Grid container spacing={2} direction="column">
							<Grid item xs={12}>
								<SKALDGraph
									values={[
										pipelineResponse?.lowest_dm_star,
										pipelineResponse?.arx_dm_star,
									]}
									labels={["SKALD DM*", "ARX DM*"]}
									title="DM* Comparison"
								/>
							</Grid>
							<Grid item xs={12}>
								<SKALDGraph
									values={[
										pipelineResponse?.num_eq_classes,
										pipelineResponse?.arx_eq_classes,
									]}
									labels={[
										"SKALD Equivalence Classes",
										"ARX Equivalence Classes",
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

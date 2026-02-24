import { useState } from "react";
import { useSelector } from "react-redux";
import { getOutput } from "@/store/output/outputSlice";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
import BarChart from "@/components/ReusableComponents/Echarts/BarChart";
import { toBarChartData } from "@/utils/equivalenceClassStats";
import { Box, Typography, Button } from "@mui/material";

const ROWS_TO_SHOW = 10;

const KAnonOutput = () => {
	const output = useSelector(getOutput);
	const [showProofGraph, setShowProofGraph] = useState(false);

	const rows =
		output?.outputs?.sample_generalized_rows ?? output?.preview;
	const equivalenceClassStats = output?.outputs?.equivalence_class_stats;

	const hasRows = Array.isArray(rows) && rows.length > 0;
	const hasProofData =
		equivalenceClassStats &&
		typeof equivalenceClassStats === "object" &&
		Object.keys(equivalenceClassStats).length > 0;

	if (!hasRows) {
		return (
			<Box sx={{ p: 3 }}>
				<Typography variant="body1" color="text.secondary">
					No preview data available.
				</Typography>
			</Box>
		);
	}

	const displayRows = rows.slice(0, ROWS_TO_SHOW);
	const barData = hasProofData ? toBarChartData(equivalenceClassStats) : null;

	return (
		<Box sx={{ p: 3 }}>
			<Typography variant="h5" gutterBottom sx={{ mb: 3 }}>
				Anonymized Output
			</Typography>
			<Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
				Showing {displayRows.length} rows
			</Typography>
			<DataTable dataObject={displayRows} numberOfRows={ROWS_TO_SHOW} />

			{hasProofData && (
				<Box sx={{ mt: 3 }}>
					<Button
						variant="outlined"
						onClick={() => setShowProofGraph((v) => !v)}
						sx={{ mb: 2 }}
					>
						{showProofGraph ? "Hide" : "Proof of K-Anonymity"}
					</Button>
					{showProofGraph && barData && (
						<BarChart
							binLabels={barData.labels}
							histogram={barData.values}
							title="Proof of K-Anonymity"
							xAxisLabel="Equivalence class size"
							yAxisLabel="Number of classes"
						/>
					)}
				</Box>
			)}
		</Box>
	);
};

export default KAnonOutput;

import { useState, useContext, useEffect, useRef } from "react";
import { useSelector } from "react-redux";
import { getOutput } from "@/store/output/outputSlice";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
import KAnonmymisedEChart from "@/components/ReusableComponents/Echarts/K-AnonGraph";
import { Box, Typography } from "@mui/material";
import { FormValuesContext } from "@/components/pages";

const ROWS_TO_SHOW = 10;

const KAnonOutput = () => {
	const output = useSelector(getOutput);
	const values = useContext(FormValuesContext);
	const [showProofGraph, setShowProofGraph] = useState(false);
	const proofGraphRef = useRef<HTMLDivElement | null>(null);

	const rows =
		output?.outputs?.sample_generalized_rows ?? output?.preview;
	const equivalenceClassStats = output?.outputs?.equivalence_class_stats;

	const hasRows = Array.isArray(rows) && rows.length > 0;
	const hasProofData =
		equivalenceClassStats &&
		typeof equivalenceClassStats === "object" &&
		Object.keys(equivalenceClassStats).length > 0;

	useEffect(() => {
		const handleOpenProofGraph = () => {
			if (!hasProofData) return;
			setShowProofGraph(true);
			setTimeout(() => {
				proofGraphRef.current?.scrollIntoView({
					behavior: "smooth",
					block: "start",
				});
			}, 0);
		};

		window.addEventListener("open-k-anon-proof-graph", handleOpenProofGraph);
		return () => {
			window.removeEventListener(
				"open-k-anon-proof-graph",
				handleOpenProofGraph,
			);
		};
	}, [hasProofData]);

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
	const kValue = Number(values?.[values?.data_type || ""]?.k_anonymize?.k ?? 0);

	return (
		<Box sx={{ p: 3 }}>
			<Typography variant="h5" gutterBottom sx={{ mb: 3 }}>
				Anonymized Output
			</Typography>
			<Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
				Showing {displayRows.length} rows
			</Typography>
			<DataTable dataObject={displayRows} numberOfRows={ROWS_TO_SHOW} />

			{showProofGraph && hasProofData && (
				<Box sx={{ mt: 3 }} ref={proofGraphRef}>
					<KAnonmymisedEChart
						data={equivalenceClassStats as Record<string, number>}
						K={kValue}
					/>
				</Box>
			)}
		</Box>
	);
};

export default KAnonOutput;

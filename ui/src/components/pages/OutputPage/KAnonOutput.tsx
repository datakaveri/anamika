import { useState, useContext, useRef } from "react";
import { useSelector } from "react-redux";
import { getOutput } from "@/store/output/outputSlice";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
import KAnonmymisedEChart from "@/components/ReusableComponents/Echarts/K-AnonGraph";
import { Box, Typography, Button } from "@mui/material";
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

	const handleProofButtonClick = () => {
		if (!hasProofData) return;
		setShowProofGraph((prev) => !prev);
		setTimeout(() => {
			proofGraphRef.current?.scrollIntoView({
				behavior: "smooth",
				block: "start",
			});
		}, 0);
	};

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
			<Box
				sx={{
					display: "flex",
					alignItems: "center",
					justifyContent: "space-between",
					mb: 3,
				}}
			>
				<Typography variant="h5" gutterBottom>
					Anonymized Output
				</Typography>
				{hasProofData && (
					<Button variant="outlined" onClick={handleProofButtonClick}>
						Proof of K Anonymisation
					</Button>
				)}
			</Box>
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

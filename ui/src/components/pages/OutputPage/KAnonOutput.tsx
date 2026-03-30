import { useState, useContext, useRef } from "react";
import { useSelector } from "react-redux";
import { getOutput } from "@/store/output/outputSlice";
import { DataTable } from "@/components/ReusableComponents/DataTable/DataTable";
import KAnonmymisedEChart from "@/components/ReusableComponents/Echarts/K-AnonGraph";
import {
	Accordion,
	AccordionDetails,
	AccordionSummary,
	Box,
	Button,
	Table,
	TableBody,
	TableCell,
	TableRow,
	Typography,
} from "@mui/material";
import { FormValuesContext } from "@/components/pages";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

const ROWS_TO_SHOW = 10;
const HISTORY_FORM_SNAPSHOT_KEY = "spider.historyFormSnapshot";
const HISTORY_OUTPUT_MODE_KEY = "spider.historyOutputMode";

const KAnonOutput = () => {
	const output = useSelector(getOutput);
	const values = useContext(FormValuesContext);
	const [showProofGraph, setShowProofGraph] = useState(false);
	const proofGraphRef = useRef<HTMLDivElement | null>(null);
	const isHistoryOutputMode = sessionStorage.getItem(HISTORY_OUTPUT_MODE_KEY) === "true";
	let historyFormSnapshot: any = null;
	if (isHistoryOutputMode) {
		try {
			historyFormSnapshot = JSON.parse(
				sessionStorage.getItem(HISTORY_FORM_SNAPSHOT_KEY) || "null",
			);
		} catch {
			historyFormSnapshot = null;
		}
	}
	const effectiveValues =
		isHistoryOutputMode &&
		historyFormSnapshot &&
		(!values?.data_type || !values?.[values.data_type])
			? historyFormSnapshot
			: values;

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
	const dataType = effectiveValues?.data_type || "";
	const kValue = Number(effectiveValues?.[dataType]?.k_anonymize?.k ?? 0);
	const suppressionLimit = effectiveValues?.[dataType]?.suppression_limit;
	const selectedByOperation = [
		{ label: "Suppression", items: effectiveValues?.[dataType]?.suppress || [] },
		{ label: "Encryption", items: effectiveValues?.[dataType]?.encrypt || [] },
		{ label: "Masking", items: effectiveValues?.[dataType]?.masking || [] },
		{ label: "Hashing", items: effectiveValues?.[dataType]?.hashing_with_salt || [] },
		{ label: "Tokenization", items: effectiveValues?.[dataType]?.tokenization || [] },
		{ label: "Charcloak", items: effectiveValues?.[dataType]?.charcloak || [] },
		{
			label: "K-Anonymization",
			items:
				effectiveValues?.[dataType]?.quasi_identifiers ||
				effectiveValues?.[dataType]?.generalize ||
				[],
		},
	].filter((entry) => Array.isArray(entry.items) && entry.items.length > 0);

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
					Sample of Anonymised Data (Showing first {ROWS_TO_SHOW} rows)
				</Typography>
				{hasProofData && (
					<Button variant="outlined" onClick={handleProofButtonClick}>
						Proof of K Anonymisation
					</Button>
				)}
			</Box>
			<Accordion sx={{ mb: 2 }} defaultExpanded={false}>
				<AccordionSummary expandIcon={<ExpandMoreIcon />}>
					<Typography fontWeight={700}>Selected Attributes Summary</Typography>
				</AccordionSummary>
				<AccordionDetails>
					{selectedByOperation.length === 0 ? (
						<Typography variant="body2" color="text.secondary">
							No selected attributes found in form values.
						</Typography>
					) : (
						<Table size="small">
							<TableBody>
								{selectedByOperation.map((entry) => (
									<TableRow key={entry.label}>
										<TableCell sx={{ fontWeight: 700, width: "34%" }}>
											{entry.label}
										</TableCell>
										<TableCell>{entry.items.join(", ")}</TableCell>
									</TableRow>
								))}
								<TableRow>
									<TableCell sx={{ fontWeight: 700, width: "34%" }}>
										K
									</TableCell>
									<TableCell>{kValue || "-"}</TableCell>
								</TableRow>
								<TableRow>
									<TableCell sx={{ fontWeight: 700, width: "34%" }}>
										Suppression Limit
									</TableCell>
									<TableCell>
										{suppressionLimit !== undefined &&
										suppressionLimit !== null &&
										suppressionLimit !== ""
											? suppressionLimit
											: "-"}
									</TableCell>
								</TableRow>
							</TableBody>
						</Table>
					)}
				</AccordionDetails>
			</Accordion>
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

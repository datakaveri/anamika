import { useState, useContext, useRef } from "react";
import { useTheme } from "@mui/material/styles";
import { useSelector } from "react-redux";
import { getOutput } from "@/store/output/outputSlice";
import { getFormValues } from "@/store/pipeline/pipelineSlice";
import { nestedSection } from "@/utils/nestedJson";
import { fhirSection } from "@/utils/fhirConfig";
import KAnonmymisedEChart from "@/components/ReusableComponents/Echarts/K-AnonGraph";
import {
	Box,
	Button,
	Chip,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	Typography,
} from "@mui/material";
import DownloadIcon from "@mui/icons-material/Download";
import Papa from "papaparse";
import { FormValuesContext } from "@/components/pages";
import { getLocalDatasetPreviewRows } from "@/store/localDataset/localDatasetSlice";
import { saveBlob } from "@/components/ReusableComponents/DatasetUploadWorker/datasetUploadClient";

const ROWS_TO_SHOW = 10;
const HISTORY_FORM_SNAPSHOT_KEY = "spider.historyFormSnapshot";
const HISTORY_OUTPUT_MODE_KEY = "spider.historyOutputMode";

type TechniqueStyleEntry = { label: string; bg: string; color: string };
type TechniqueStyleMap = Record<string, TechniqueStyleEntry>;

const TECHNIQUE_STYLE_LIGHT: TechniqueStyleMap = {
	suppress:          { label: "Suppressed",  bg: "#fee2e2", color: "#dc2626" },
	hashing_with_salt: { label: "Hashed",      bg: "#dbeafe", color: "#1d4ed8" },
	encrypt:           { label: "Encrypted",   bg: "#dcfce7", color: "#15803d" },
	masking:           { label: "Masked",      bg: "#fef3c7", color: "#d97706" },
	tokenization:      { label: "Tokenised",   bg: "#ede9fe", color: "#7c3aed" },
	charcloak:         { label: "Charcloak",   bg: "#f3f4f6", color: "#6b7280" },
	quasi_categorical: { label: "Generalised", bg: "#fff7ed", color: "#c2410c" },
	quasi_numerical:   { label: "Generalised", bg: "#fff7ed", color: "#c2410c" },
	sensitive:         { label: "Sensitive",   bg: "#fce7f3", color: "#be185d" },
};

const TECHNIQUE_STYLE_DARK: TechniqueStyleMap = {
	suppress:          { label: "Suppressed",  bg: "rgba(239,68,68,0.18)",   color: "#fca5a5" },
	hashing_with_salt: { label: "Hashed",      bg: "rgba(59,130,246,0.18)",  color: "#93c5fd" },
	encrypt:           { label: "Encrypted",   bg: "rgba(34,197,94,0.18)",   color: "#86efac" },
	masking:           { label: "Masked",      bg: "rgba(234,179,8,0.18)",   color: "#fde68a" },
	tokenization:      { label: "Tokenised",   bg: "rgba(139,92,246,0.18)",  color: "#c4b5fd" },
	charcloak:         { label: "Charcloak",   bg: "rgba(100,116,139,0.18)", color: "#cbd5e1" },
	quasi_categorical: { label: "Generalised", bg: "rgba(249,115,22,0.18)",  color: "#fdba74" },
	quasi_numerical:   { label: "Generalised", bg: "rgba(249,115,22,0.18)",  color: "#fdba74" },
	sensitive:         { label: "Sensitive",   bg: "rgba(236,72,153,0.18)",  color: "#f9a8d4" },
};


export const buildColTechniqueMap = (vals: any, dataType: string): Record<string, string> => {
	const d = vals?.[dataType];
	if (!d) return {};
	const map: Record<string, string> = {};

	(d.suppress || []).forEach((c: string) => { map[c] = "suppress"; });
	(d.hashing_with_salt || []).forEach((c: string) => { map[c] = "hashing_with_salt"; });
	(d.charcloak || []).forEach((c: string) => { map[c] = "charcloak"; });
	(d.sensitive || []).forEach((c: string) => { map[c] = "sensitive"; });

	(d.encrypt || []).forEach((item: any) => {
		if (typeof item === "string") map[item] = "encrypt";
		else Object.keys(item).forEach((c) => { map[c] = "encrypt"; });
	});

	(d.masking || []).forEach((item: any) => {
		if (typeof item === "string") map[item] = "masking";
		else if (item?.column) map[item.column] = "masking";
	});

	(d.tokenization || []).forEach((item: any) => {
		if (typeof item === "string") map[item] = "tokenization";
		else if (item?.column) map[item.column] = "tokenization";
	});

	(d.quasi_identifiers?.categorical || []).forEach((item: any) => {
		if (item?.column) map[item.column] = "quasi_categorical";
	});
	(d.quasi_identifiers?.numerical || []).forEach((item: any) => {
		if (item?.column) map[item.column] = "quasi_numerical";
	});

	return map;
};

const TechniqueTag = ({ technique }: { technique: string }) => {
	const tagTheme = useTheme();
	const TECHNIQUE_STYLE = tagTheme.palette.mode === "dark" ? TECHNIQUE_STYLE_DARK : TECHNIQUE_STYLE_LIGHT;
	const style = TECHNIQUE_STYLE[technique];
	if (!style) return null;
	return (
		<Box
			component="span"
			sx={{
				display: "inline-block",
				mt: 0.35,
				fontSize: "0.6rem",
				fontWeight: 700,
				px: 0.6,
				py: 0.1,
				borderRadius: 0.5,
				background: style.bg,
				color: style.color,
				whiteSpace: "nowrap",
				lineHeight: 1.6,
			}}
		>
			{style.label}
		</Box>
	);
};

/** A cell's text. Objects and arrays (nested JSON output) are shown as JSON:
 *  rendered as-is they crash the page (React error #31). */
const cellText = (v: unknown): string =>
	v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

export const BeforeAfterCard = ({
	beforeRows,
	afterRows,
	colTechniqueMap,
}: {
	beforeRows: any[];
	afterRows: any[];
	colTechniqueMap: Record<string, string>;
}) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const [tab, setTab] = useState<"before" | "after">("after");
	const [animState, setAnimState] = useState({ key: 0, dir: "R" as "L" | "R" });

	const switchTab = (newTab: "before" | "after") => {
		if (newTab === tab) return;
		setAnimState((prev) => ({ key: prev.key + 1, dir: newTab === "after" ? "R" : "L" }));
		setTab(newTab);
	};

	if (!beforeRows.length || !afterRows.length) return null;

	// Canonical column order is always the original (before) order
	const allCols = Object.keys(beforeRows[0]);
	const afterColSet = new Set(Object.keys(afterRows[0]));
	const suppressedCols = new Set(allCols.filter((c) => !afterColSet.has(c)));

	const rowCount = Math.min(beforeRows.length, afterRows.length, ROWS_TO_SHOW);

	let transformedCells = 0;
	for (let i = 0; i < rowCount; i++) {
		for (const col of allCols) {
			if (!suppressedCols.has(col)) {
				if (String(beforeRows[i]?.[col] ?? "") !== String(afterRows[i]?.[col] ?? "")) {
					transformedCells++;
				}
			}
		}
	}

	const displayRows = (tab === "before" ? beforeRows : afterRows).slice(0, rowCount);

	return (
		<Box sx={{ mt: 2, mb: 2 }}>
			<Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1.5, flexWrap: "wrap", gap: 1 }}>
				<Box>
					<Typography variant="subtitle1" fontWeight={700}>
						Before vs After Anonymisation
					</Typography>
					<Box sx={{ display: "flex", gap: 0.75, mt: 0.5, flexWrap: "wrap" }}>
						{suppressedCols.size > 0 && (
							<Chip size="small" label={`${suppressedCols.size} suppressed`} color="error" variant="outlined" sx={{ height: 20, fontSize: "0.68rem" }} />
						)}
						{transformedCells > 0 && (
							<Chip size="small" label={`${transformedCells} cells transformed`} color="success" variant="outlined" sx={{ height: 20, fontSize: "0.68rem" }} />
						)}
						<Chip size="small" label={`${rowCount} rows`} variant="outlined" sx={{ height: 20, fontSize: "0.68rem" }} />
					</Box>
				</Box>
				<Box sx={{ display: "flex", border: isDark ? "1px solid rgba(45,212,167,0.25)" : "1px solid #e0e0e0", borderRadius: 1.5, overflow: "hidden" }}>
					{(["before", "after"] as const).map((t) => (
						<Box
							key={t}
							onClick={() => switchTab(t)}
							sx={{
								px: 2,
								py: 0.6,
								cursor: "pointer",
								fontSize: "0.8rem",
								fontWeight: tab === t ? 700 : 400,
								background: tab === t
									? (isDark
										? (t === "before" ? "rgba(239,68,68,0.15)" : "rgba(45,212,167,0.12)")
										: (t === "before" ? "#fff5f5" : "#f0fdf4"))
									: "transparent",
								color: tab === t
									? (isDark
										? (t === "before" ? "#fca5a5" : "#86efac")
										: (t === "before" ? "#991b1b" : "#166534"))
									: "text.secondary",
								transition: "all 0.15s ease",
								userSelect: "none",
							}}
						>
							{t === "before" ? "Before" : "After"}
						</Box>
					))}
				</Box>
			</Box>

			<Box
				key={animState.key}
				sx={{
					"@keyframes flip-from-right": {
						"0%":   { transform: "perspective(1400px) rotateY(32deg) translateZ(-40px)", opacity: 0 },
						"100%": { transform: "perspective(1400px) rotateY(0deg)  translateZ(0)",     opacity: 1 },
					},
					"@keyframes flip-from-left": {
						"0%":   { transform: "perspective(1400px) rotateY(-32deg) translateZ(-40px)", opacity: 0 },
						"100%": { transform: "perspective(1400px) rotateY(0deg)   translateZ(0)",     opacity: 1 },
					},
					animation: `${animState.dir === "R" ? "flip-from-right" : "flip-from-left"} 0.42s cubic-bezier(0.34, 1.3, 0.64, 1)`,
					transformOrigin: "center center",
					willChange: "transform, opacity",
				}}
			>
				<Box
					sx={{
						overflowX: "auto",
						borderRadius: 2,
						border: "1.5px solid",
						borderColor: tab === "before"
						? (isDark ? "rgba(239,68,68,0.35)" : "#fca5a5")
						: (isDark ? "rgba(45,212,167,0.3)" : "#86efac"),
						transition: "border-color 0.2s ease",
					}}
				>
					<Table size="small" sx={{ minWidth: 400 }}>
						<TableHead>
							<TableRow sx={{ background: tab === "before"
								? (isDark ? "rgba(239,68,68,0.08)" : "#fff5f5")
								: (isDark ? "rgba(45,212,167,0.08)" : "#f0fdf4") }}>
								{allCols.map((col) => {
									const technique = suppressedCols.has(col) ? "suppress" : colTechniqueMap[col];
									return (
										<TableCell
											key={col}
											sx={{
												fontWeight: 700,
												fontSize: "0.72rem",
												whiteSpace: "nowrap",
												py: 0.75,
												verticalAlign: "top",
												borderBottom: "2px solid",
												borderColor: tab === "before"
													? (isDark ? "rgba(239,68,68,0.3)" : "#fca5a5")
													: (isDark ? "rgba(45,212,167,0.25)" : "#86efac"),
											}}
										>
											<Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 0 }}>
												<span>{col}</span>
												{tab === "after" && technique && (
													<TechniqueTag technique={technique} />
												)}
											</Box>
										</TableCell>
									);
								})}
							</TableRow>
						</TableHead>
						<TableBody>
							{displayRows.map((row, rowIdx) => (
								<TableRow
									key={rowIdx}
									sx={{ "&:nth-of-type(even)": { background: isDark ? "rgba(255,255,255,0.03)" : "#fafafa" }, "&:last-child td": { border: 0 } }}
								>
									{allCols.map((col) => {
										const isSuppressed = suppressedCols.has(col);
										const beforeVal = cellText(beforeRows[rowIdx]?.[col]);
										const afterVal = cellText(afterRows[rowIdx]?.[col]);
										const isTransformed = tab === "after" && !isSuppressed && beforeVal !== afterVal;

										return (
											<TableCell
												key={col}
												sx={{
													fontSize: "0.72rem",
													fontFamily: "monospace",
													maxWidth: 160,
													overflow: "hidden",
													textOverflow: "ellipsis",
													whiteSpace: "nowrap",
													py: 0.6,
													...(isTransformed && {
														background: isDark ? "rgba(45,212,167,0.12)" : "#f0fdf4",
														color: isDark ? "#86efac" : "#15803d",
														fontWeight: 600,
													}),
													...(tab === "after" && isSuppressed && {
														background: isDark ? "transparent" : "#f9fafb",
														color: isDark ? "#4a5e72" : "#9ca3af",
														fontStyle: "italic",
													}),
												}}
											>
												{tab === "after" && isSuppressed ? "—" : (row[col] == null ? "—" : cellText(row[col]))}
											</TableCell>
										);
									})}
								</TableRow>
							))}
						</TableBody>
					</Table>
				</Box>
				<Typography variant="caption" color="text.secondary" sx={{ mt: 0.75, display: "block" }}>
					{tab === "after"
						? "Green cells = transformed values · Grey — = suppressed"
						: "Original data before any anonymisation was applied"}
				</Typography>
			</Box>
		</Box>
	);
};


const KAnonOutput = () => {
	const output = useSelector(getOutput);
	const previewRows = useSelector(getLocalDatasetPreviewRows);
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

	const rows = output?.outputs?.sample_generalized_rows ?? output?.preview;
	// The submitted config, for telling a nested_json run apart: the store's
	// copy, or the one saved at Continue when a reload has emptied the store.
	const submittedConfig = useSelector(getFormValues);
	const storedConfig = () => {
		try {
			return JSON.parse(localStorage.getItem("formValues") || "null");
		} catch {
			return null;
		}
	};
	const equivalenceClassStats = output?.outputs?.equivalence_class_stats;

	const hasRows = Array.isArray(rows) && rows.length > 0;
	const hasProofData =
		equivalenceClassStats &&
		typeof equivalenceClassStats === "object" &&
		Object.keys(equivalenceClassStats).length > 0;

	// Only the sample rows the enclave returned inline are available here — the
	// full anonymised dataset is written straight to the output blob container
	// and never reaches the browser. Name the file accordingly so it can't be
	// mistaken for the complete output.
	const handleDownloadSample = () => {
		const sampleRows = (rows as Record<string, unknown>[]).slice(0, ROWS_TO_SHOW);
		if (!sampleRows.length) return;
		const csv = Papa.unparse(sampleRows);
		saveBlob(
			new Blob([csv], { type: "text/csv;charset=utf-8;" }),
			`${dataType || "anonymised"}_sample_${sampleRows.length}_rows.csv`,
		);
	};

	const handleProofButtonClick = () => {
		if (!hasProofData) return;
		setShowProofGraph((prev) => !prev);
		setTimeout(() => {
			proofGraphRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
		}, 0);
	};

	if (!hasRows) {
		// A nested JSON run (SKALD nested_json mode) writes whole documents to the
		// output container and reports counts, not sample rows, so there is never
		// a table to show here. Say what it did instead of "no preview".
		// A FHIR Bundle run (fhir_bundle mode) is the same: one bundle in, one
		// anonymised bundle out, counts only.
		const fhirRun = fhirSection(submittedConfig) ?? fhirSection(storedConfig());
		const nested = nestedSection(submittedConfig) ?? nestedSection(storedConfig()) ?? fhirRun;
		if (nested) {
			const o = (output?.outputs ?? {}) as Record<string, unknown>;
			const stats: [string, unknown][] = [
				["Documents written", o.documents_written],
				["Documents skipped", o.documents_skipped],
				["Fields seen", o.paths_seen],
				["Fields kept", o.paths_kept],
				// fhir_bundle only: Observations a code rule dropped, and released
				// values the sweep removed for holding a name or identifier.
				["Resources dropped", o.resources_dropped],
				["Removed by the sweep", o.propagation_suppressed],
			];
			return (
				<Box sx={{ p: 3 }}>
					<Typography variant="h5" sx={{ mb: 2 }}>
						Anonymisation Results
					</Typography>
					<Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
						{fhirRun
							? "The anonymised FHIR Bundle was written to your output blob container as <name>_anonymised.fhir.json, with a census of what happened to every element (fhir_bundle_census.csv). FHIR runs return no sample rows to preview here."
							: "The de-identified documents were written to your output blob container, one per input document, in the same nested structure. Nested runs return no sample rows to preview here."}
					</Typography>
					{stats.some(([, v]) => typeof v === "number") && (
						<Box sx={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
							{stats
								.filter(([, v]) => typeof v === "number")
								.map(([label, v]) => (
									<Box key={label}>
										<Typography variant="caption" color="text.secondary" display="block">
											{label}
										</Typography>
										<Typography variant="body2" fontWeight={600}>
											{(v as number).toLocaleString()}
										</Typography>
									</Box>
								))}
						</Box>
					)}
				</Box>
			);
		}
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
	const colTechniqueMap = buildColTechniqueMap(effectiveValues, dataType);


	return (
		<Box sx={{ p: 3 }}>
			<Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2 }}>
				<Typography variant="h5">Anonymisation Results</Typography>
				<Box sx={{ display: "flex", gap: 1 }}>
					<Button
						variant="outlined"
						startIcon={<DownloadIcon />}
						onClick={handleDownloadSample}
					>
						Download sample ({displayRows.length} rows)
					</Button>
					{hasProofData && (
						<Button variant="outlined" onClick={handleProofButtonClick}>
							{showProofGraph ? "Hide" : "Proof of K Anonymisation"}
						</Button>
					)}
				</Box>
			</Box>

			<BeforeAfterCard
				beforeRows={previewRows}
				afterRows={displayRows}
				colTechniqueMap={colTechniqueMap}
			/>

			<Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: "block" }}>
				The download contains only these {displayRows.length} preview rows. The full
				anonymised dataset is written to your output blob container.
			</Typography>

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

import { useEffect, useState } from "react";
import {
	Accordion,
	AccordionDetails,
	AccordionSummary,
	Alert,
	Box,
	Button,
	Chip,
	CircularProgress,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	IconButton,
	LinearProgress,
	Table,
	TableBody,
	TableCell,
	TableContainer,
	TableHead,
	TableRow,
	Tooltip,
	Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import CloseIcon from "@mui/icons-material/Close";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import { localFileRef } from "@/store/localDataset/localFileRef";
import {
	nestedDatasetKey,
	runNestedInventory,
	runNestedSuggest,
	selectNestedConfig,
} from "@/store/nestedConfig/nestedConfigSlice";
import { nested_suggest } from "@/environments/environments";
import type { NestedReviewRow, NestedSuggestResult } from "@/types/nestedConfigTypes";

/**
 * The Privacy Assistant for nested JSON: the counterpart of
 * PrivacyAssistantModal for CSV.
 *
 * It ends the same way, with "Apply to Form": the suggestion fills the ordinary
 * technique panels, with paths for columns, and the user edits it there like any
 * other config. This dialog only shows what the assistant decided and why. The
 * config that runs is built from the form at the Summary step.
 */

/** Labels and tones from the service's own action table. */
const ACTION_LABEL: Record<string, { label: string; tone: "success" | "error" | "warning" | "default" }> = {
	keep: { label: "Kept", tone: "success" },
	suppress: { label: "Removed", tone: "error" },
	hashing_with_salt: { label: "Hashed", tone: "warning" },
	qi_constraints: { label: "Date coarsened", tone: "warning" },
	size: { label: "Age banded", tone: "warning" },
	masking: { label: "Partly masked", tone: "warning" },
	charcloak: { label: "Scrambled", tone: "warning" },
	tokenization: { label: "Tokenized", tone: "warning" },
	encrypt: { label: "Encrypted", tone: "warning" },
	free_text: { label: "Kept (pre-cleaned)", tone: "success" },
};

const actionChip = (action: string) => {
	const a = ACTION_LABEL[action] ?? { label: action, tone: "default" as const };
	return <Chip size="small" label={a.label} color={a.tone} variant="outlined" />;
};

const formatParams = (params?: Record<string, unknown>) =>
	params && Object.keys(params).length
		? Object.entries(params)
				.map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
				.join(", ")
		: "";

const formatElapsed = (ms: number) => {
	const s = Math.max(0, Math.floor(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** "45 seconds", "1 minute", "2 minutes" — rounded, it is an estimate. */
const formatDuration = (seconds: number) =>
	seconds < 90 ? `${Math.round(seconds / 5) * 5} seconds` : `${Math.round(seconds / 60)} minutes`;

const mono = { fontFamily: "monospace", fontSize: "0.8rem", wordBreak: "break-all" } as const;

interface NestedSuggestDialogProps {
	open: boolean;
	onClose: () => void;
	/** The form's data_type, sent as dataset_name. */
	datasetName: string;
	onApply: (result: NestedSuggestResult) => void;
}

const NestedSuggestDialog = ({ open, onClose, datasetName, onApply }: NestedSuggestDialogProps) => {
	const dispatch = useDispatch<AppDispatch>();
	const state = useSelector(selectNestedConfig);
	const file = localFileRef.file;
	const key = file ? nestedDatasetKey(file) : null;
	// Anything in the store for another file is not this dataset's — treat as empty.
	const current = key !== null && state.datasetKey === key;
	const inventory = current ? state.inventory : null;
	const result = current ? state.result : null;
	const suggestStatus = current ? state.suggestStatus : "idle";
	const inventoryStatus = current ? state.inventoryStatus : "idle";

	const [now, setNow] = useState(Date.now());

	// The inventory is sub-second and is what tells the user, before a run,
	// what will be classified and how long it will take.
	useEffect(() => {
		if (open && file && datasetName && inventoryStatus === "idle") {
			dispatch(runNestedInventory({ file, datasetName }));
		}
	}, [dispatch, open, file, datasetName, inventoryStatus]);

	useEffect(() => {
		if (suggestStatus !== "pending") return;
		const id = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(id);
	}, [suggestStatus]);

	// A batching service reports its own ceiling; one that predates batching has
	// only the per-run limit, which the UI then has to know about itself.
	const limits = current ? state.limits : null;
	const maxPaths = limits?.maxTotalPaths ?? nested_suggest.maxPaths;
	const tooManyPaths = (inventory?.length ?? 0) > maxPaths;
	const batches = limits?.batches ?? 1;
	const job = current ? state.job : null;
	const flags = result?.flags ?? [];
	const canGenerate =
		Boolean(file) && inventoryStatus === "succeeded" && !tooManyPaths && suggestStatus !== "pending";

	const generate = () => {
		if (file && canGenerate) dispatch(runNestedSuggest({ file, datasetName }));
	};

	const reviewRows: NestedReviewRow[] = result?.review ?? [];
	const disagreements = reviewRows.filter((r) => r.model_intended).length;

	return (
		<Dialog
			open={open}
			onClose={onClose}
			maxWidth="lg"
			fullWidth
			PaperProps={{ sx: { minHeight: "70vh", maxHeight: "90vh" } }}
		>
			<DialogTitle sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", pb: 1 }}>
				<Box>
					<Typography variant="h6" fontWeight={700}>
						Privacy Configuration Assistant
					</Typography>
					<Typography variant="body2" color="text.secondary">
						AI-powered field analysis for nested JSON, by path
					</Typography>
				</Box>
				<IconButton size="small" onClick={onClose}>
					<CloseIcon />
				</IconButton>
			</DialogTitle>

			<DialogContent dividers sx={{ overflowY: "auto" }}>
				{!file && (
					<Alert severity="warning">
						The suggestion reads the file from this browser, and none is loaded. Go back to the
						Data step and pick the JSON file again.
					</Alert>
				)}

				{/* ── Fields found ─────────────────────────────────────────── */}
				{file && (
					<Box sx={{ mb: 3 }}>
						<Typography variant="h6" sx={{ mb: 1 }}>
							Fields found
						</Typography>
						{inventoryStatus === "pending" && (
							<Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
								<CircularProgress size={18} />
								<Typography variant="body2" color="text.secondary">
									Reading the structure of {file.name}…
								</Typography>
							</Box>
						)}
						{inventoryStatus === "failed" && state.inventoryError && (
							<Alert
								severity="error"
								action={
									<Button
										color="inherit"
										size="small"
										onClick={() => dispatch(runNestedInventory({ file, datasetName }))}
									>
										Retry
									</Button>
								}
							>
								{state.inventoryError.description}
							</Alert>
						)}
						{inventory && (
							<>
								<Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
									{inventory.length} field{inventory.length === 1 ? "" : "s"}.{" "}
									<Box component="span" sx={mono}>
										[]
									</Box>{" "}
									means every item of a list.
									{state.sampledRecords !== null && current
										? ` Read from the first ${state.sampledRecords.toLocaleString()} records of the file.`
										: ""}
								</Typography>
								{!tooManyPaths && batches > 1 && (
									<Alert severity="info" sx={{ mb: 1 }}>
										The fields are analysed in {batches} batches of up to{" "}
										{limits?.maxPathsPerBatch ?? nested_suggest.maxPaths}, about{" "}
										{nested_suggest.secondsPerBatch} seconds each, so this takes around{" "}
										{formatDuration(batches * nested_suggest.secondsPerBatch)}.
									</Alert>
								)}
								{tooManyPaths && (
									<Alert severity="warning" sx={{ mb: 1 }}>
										This file has {inventory.length} fields, and the suggestion service handles at
										most {maxPaths}, so a configuration cannot be generated for it yet. Fewer records
										will not help when every record has the same fields.
									</Alert>
								)}
								<TableContainer
									sx={{ maxHeight: 280, border: 1, borderColor: "divider", borderRadius: 1 }}
								>
									<Table size="small" stickyHeader>
										<TableHead>
											<TableRow>
												<TableCell>Path</TableCell>
												<TableCell align="right">Present</TableCell>
												<TableCell align="right">Distinct</TableCell>
												<TableCell>Examples</TableCell>
											</TableRow>
										</TableHead>
										<TableBody>
											{inventory.map((row) => (
												<TableRow key={row.path}>
													<TableCell sx={mono}>{row.path}</TableCell>
													<TableCell align="right">{row.non_empty ?? row.occurrences ?? ""}</TableCell>
													<TableCell align="right">
														{row.distinct_capped ? "≥" : ""}
														{row.distinct_count ?? ""}
													</TableCell>
													<TableCell sx={{ ...mono, color: "text.secondary" }}>
														{(row.example_values ?? []).map((v) => JSON.stringify(v)).join(", ")}
													</TableCell>
												</TableRow>
											))}
										</TableBody>
									</Table>
								</TableContainer>
							</>
						)}
					</Box>
				)}

				{/* ── Generate ─────────────────────────────────────────────── */}
				{file && !result && (
					<Box sx={{ mb: 3 }}>
						{suggestStatus === "pending" ? (
							<Box>
								<LinearProgress sx={{ mb: 1 }} />
								<Typography variant="body2">
									{job?.status === "queued"
										? "Waiting for another suggestion to finish…"
										: job?.batches && job.batches > 1
										? `Generating a configuration — batch ${Math.min(job.batchesDone + 1, job.batches)} of ${job.batches}…`
										: "Generating a configuration…"}{" "}
									{formatElapsed(now - (state.suggestStartedAt ?? now))}
								</Typography>
								<Typography variant="caption" color="text.secondary">
									{job?.batches && job.batches > 1
										? `About ${nested_suggest.secondsPerBatch} seconds per batch, ${formatDuration(job.batches * nested_suggest.secondsPerBatch)} in all.`
										: `This usually takes under ${formatDuration(nested_suggest.secondsPerBatch * 2)}.`}{" "}
									
								</Typography>
							</Box>
						) : (
							<CustomButton
								onClick={generate}
								disabled={!canGenerate}
								startIcon={<AutoFixHighIcon />}
							>
								Generate configuration
							</CustomButton>
						)}
					</Box>
				)}

				{suggestStatus === "failed" && state.suggestError && current && (
					<Alert
						severity="error"
						sx={{ mb: 3 }}
						action={
							// 400s are about the file: the same request fails the same way.
							state.suggestError.status !== 400 && state.suggestError.status !== 413 ? (
								<Button color="inherit" size="small" onClick={generate} disabled={!canGenerate}>
									Try again
								</Button>
							) : undefined
						}
					>
						{state.suggestError.description}
					</Alert>
				)}

				{/* ── Review ───────────────────────────────────────────────── */}
				{result && (
					<Box sx={{ mb: 3 }}>
						{flags.length > 0 && (
							<Alert severity="warning" sx={{ mb: 2 }}>
								<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
									Needs your decision
								</Typography>
								<Box component="ul" sx={{ m: 0, pl: 2.5 }}>
									{flags.map((f, i) => (
										<li key={i}>
											<Typography variant="body2">{f}</Typography>
										</li>
									))}
								</Box>
							</Alert>
						)}

						<Typography variant="h6" sx={{ mb: 0.5 }}>
							What happens to each field
						</Typography>
						{disagreements > 0 && (
							<Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
								Highlighted rows are where the model meant one thing and the configuration does
								another; the configuration is what will run.
							</Typography>
						)}
						<TableContainer
							sx={{ maxHeight: 420, border: 1, borderColor: "divider", borderRadius: 1, mb: 2 }}
						>
							<Table size="small" stickyHeader>
								<TableHead>
									<TableRow>
										<TableCell>Path</TableCell>
										<TableCell>Result</TableCell>
										<TableCell>Decided by</TableCell>
										<TableCell>Why</TableCell>
									</TableRow>
								</TableHead>
								<TableBody>
									{reviewRows.map((row) => (
										<TableRow
											key={row.path}
											sx={
												row.model_intended
													? { bgcolor: (t) => alpha(t.palette.warning.main, 0.12) }
													: undefined
											}
										>
											<TableCell sx={mono}>{row.path}</TableCell>
											<TableCell>
												{actionChip(row.action)}
												{row.model_intended && (
													<Typography variant="caption" display="block" color="warning.main">
														Model intended: {ACTION_LABEL[row.model_intended]?.label ?? row.model_intended}
													</Typography>
												)}
											</TableCell>
											<TableCell sx={mono}>
												{row.matched_by === "<default>" ? (
													<Tooltip title="No rule matched this path, so it is removed by default.">
														<span>no rule (default)</span>
													</Tooltip>
												) : (
													row.matched_by
												)}
											</TableCell>
											<TableCell>
												<Typography variant="body2">{row.reason}</Typography>
												{formatParams(row.params) && (
													<Typography variant="caption" color="text.secondary" sx={mono}>
														{formatParams(row.params)}
													</Typography>
												)}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</TableContainer>

						{result.warnings.length > 0 && (
							<Accordion disableGutters sx={{ mb: 1 }}>
								<AccordionSummary expandIcon={<ExpandMoreIcon />}>
									<Typography variant="body2">
										Adjustments made to the model's answer ({result.warnings.length})
									</Typography>
								</AccordionSummary>
								<AccordionDetails>
									<Box component="ul" sx={{ m: 0, pl: 2.5 }}>
										{result.warnings.map((w, i) => (
											<li key={i}>
												<Typography variant="body2" color="text.secondary">
													{w}
												</Typography>
											</li>
										))}
									</Box>
								</AccordionDetails>
							</Accordion>
						)}
					</Box>
				)}
			</DialogContent>

			<DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
				<Button onClick={onClose} variant="outlined">
					Close
				</Button>
				{result && (
					<CustomButton onClick={generate} disabled={!canGenerate} startIcon={<AutoFixHighIcon />} color="#c77d00">
						Generate again
					</CustomButton>
				)}
				<Button
					variant="contained"
					disabled={!result || suggestStatus === "pending"}
					onClick={() => result && onApply(result)}
				>
					Apply to Form
				</Button>
			</DialogActions>
		</Dialog>
	);
};

export default NestedSuggestDialog;

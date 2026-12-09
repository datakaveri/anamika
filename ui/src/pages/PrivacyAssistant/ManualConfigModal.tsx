import { useState, useMemo } from "react";
import {
	Alert,
	Box,
	Button,
	Chip,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	FormControl,
	IconButton,
	MenuItem,
	Select,
	Tooltip,
	Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import HistoryIcon from "@mui/icons-material/History";
import TuneIcon from "@mui/icons-material/Tune";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";
import { getLocalDatasetFileName } from "@/store/localDataset/localDatasetSlice";
import { getBlobUrl } from "@/store/privacyAssistant/privacyAssistantSlice";
import { SuggestConfigResponse } from "@/types/suggestConfigTypes";

// ── Types ──────────────────────────────────────────────────────────────────

type TechniqueKey =
	| "skip"
	| "suppress"
	| "hashing_with_salt"
	| "encrypt"
	| "encrypt_fpe"
	| "masking"
	| "tokenization"
	| "charcloak"
	| "free_text_anonymization"
	| "quasi_categorical"
	| "quasi_numerical";

interface HistoryEntry {
	id: string;
	savedAt: number;
	datasetKey: string;
	assignments: Record<string, TechniqueKey>;
}

interface ManualConfigModalProps {
	open: boolean;
	onClose: () => void;
	onApply: (config: SuggestConfigResponse) => void;
}

// ── Constants ──────────────────────────────────────────────────────────────

const TECHNIQUES: { value: TechniqueKey; label: string; color: string }[] = [
	{ value: "skip",             label: "No treatment",              color: "#6b7280" },
	{ value: "suppress",         label: "Suppress (remove)",         color: "#dc2626" },
	{ value: "hashing_with_salt",label: "Hash (pseudonymise)",       color: "#1d4ed8" },
	{ value: "encrypt",          label: "Encrypt (standard)",        color: "#15803d" },
	{ value: "encrypt_fpe",      label: "Encrypt (format-pres.)",    color: "#0e7490" },
	{ value: "masking",          label: "Mask",                      color: "#d97706" },
	{ value: "tokenization",     label: "Tokenise",                  color: "#7c3aed" },
	{ value: "charcloak",        label: "Charcloak",                 color: "#6b7280" },
	{ value: "free_text_anonymization", label: "Free Text Anonymization", color: "#9333ea" },
	{ value: "quasi_categorical",label: "Generalise (categorical)",  color: "#c2410c" },
	{ value: "quasi_numerical",  label: "Generalise (numerical)",    color: "#c2410c" },
];

const TECH_MAP = Object.fromEntries(TECHNIQUES.map((t) => [t.value, t]));

const STORAGE_KEY = "manual_config_history_v1";

// ── Helpers ────────────────────────────────────────────────────────────────

const loadHistory = (): HistoryEntry[] => {
	try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]"); }
	catch { return []; }
};

const saveToHistory = (entry: HistoryEntry) => {
	const history = loadHistory().filter((e) => e.id !== entry.id);
	localStorage.setItem(STORAGE_KEY, JSON.stringify([entry, ...history].slice(0, 30)));
};

const assignmentsToConfig = (assignments: Record<string, TechniqueKey>): SuggestConfigResponse => {
	const suppress: string[] = [];
	const hashing_with_salt: string[] = [];
	const encrypt: string[] = [];
	const format_preserving_encrypt: string[] = [];
	const masking: string[] = [];
	const tokenization: string[] = [];
	const charcloak: string[] = [];
	const free_text_anonymization: string[] = [];
	const quasi: string[] = [];

	for (const [col, tech] of Object.entries(assignments)) {
		if (tech === "skip") continue;
		if (tech === "suppress")          suppress.push(col);
		else if (tech === "hashing_with_salt") hashing_with_salt.push(col);
		else if (tech === "encrypt")      encrypt.push(col);
		else if (tech === "encrypt_fpe")  format_preserving_encrypt.push(col);
		else if (tech === "masking")      masking.push(col);
		else if (tech === "tokenization") tokenization.push(col);
		else if (tech === "charcloak")    charcloak.push(col);
		else if (tech === "free_text_anonymization") free_text_anonymization.push(col);
		else if (tech === "quasi_categorical" || tech === "quasi_numerical") quasi.push(col);
	}

	return {
		suppress,
		hashing_with_salt,
		encrypt,
		format_preserving_encrypt,
		masking,
		tokenization,
		charcloak,
		free_text_anonymization,
		...(quasi.length > 0 ? { quasi_identifiers: quasi } : {}),
	};
};

const summariseAssignments = (assignments: Record<string, TechniqueKey>): string => {
	const counts: Partial<Record<TechniqueKey, number>> = {};
	for (const tech of Object.values(assignments)) {
		if (tech !== "skip") counts[tech] = (counts[tech] ?? 0) + 1;
	}
	return Object.entries(counts)
		.map(([t, n]) => `${n}× ${TECH_MAP[t as TechniqueKey]?.label ?? t}`)
		.join(", ") || "All skipped";
};

// ── Component ──────────────────────────────────────────────────────────────

const ManualConfigModal = ({ open, onClose, onApply }: ManualConfigModalProps) => {
	const columns = useSelector(getDatasetColumns);
	const localFilename = useSelector(getLocalDatasetFileName);
	const blobUrl = useSelector(getBlobUrl);

	// Dataset key for history grouping
	const datasetKey = useMemo(
		() => localFilename || blobUrl || "unknown",
		[localFilename, blobUrl],
	);

	const [assignments, setAssignments] = useState<Record<string, TechniqueKey>>(() =>
		Object.fromEntries((columns ?? []).map((c) => [c, "skip" as TechniqueKey]))
	);
	const [showHistory, setShowHistory] = useState(true);

	const history = useMemo(
		() => loadHistory().filter((e) => e.datasetKey === datasetKey),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[datasetKey, open],
	);

	// Re-initialise assignments when columns change (e.g. dataset switch)
	const resetAssignments = () =>
		setAssignments(Object.fromEntries((columns ?? []).map((c) => [c, "skip" as TechniqueKey])));

	const handleLoad = (entry: HistoryEntry) => {
		// Merge saved assignments with current columns (new columns default to skip)
		const merged: Record<string, TechniqueKey> = Object.fromEntries(
			(columns ?? []).map((c) => [c, entry.assignments[c] ?? "skip"])
		);
		setAssignments(merged);
		setShowHistory(false);
	};

	const handleApply = () => {
		const config = assignmentsToConfig(assignments);
		// Save to history
		saveToHistory({
			id: `${datasetKey}-${Date.now()}`,
			savedAt: Date.now(),
			datasetKey,
			assignments,
		});
		onApply(config);
		onClose();
	};

	const hasColumns = columns && columns.length > 0;
	const hasAssignments = Object.values(assignments).some((v) => v !== "skip");

	return (
		<Dialog open={open} onClose={onClose} maxWidth="md" fullWidth
			PaperProps={{ sx: { minHeight: "60vh", maxHeight: "90vh" } }}>
			<DialogTitle sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", pb: 1 }}>
				<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
					<TuneIcon color="primary" />
					<Box>
						<Typography variant="h6" fontWeight={700}>Manual Configuration</Typography>
						<Typography variant="body2" color="text.secondary">
							Assign privacy techniques to columns directly
						</Typography>
					</Box>
				</Box>
				<Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
					{history.length > 0 && (
						<Tooltip title={showHistory ? "Hide history" : "Show previous configs"}>
							<IconButton size="small" onClick={() => setShowHistory((v) => !v)}
								color={showHistory ? "primary" : "default"}>
								<HistoryIcon />
							</IconButton>
						</Tooltip>
					)}
					<IconButton size="small" onClick={onClose}><CloseIcon /></IconButton>
				</Box>
			</DialogTitle>

			<DialogContent dividers sx={{ display: "flex", gap: 2, p: 0, overflow: "hidden" }}>

				{/* ── History sidebar ── */}
				{showHistory && history.length > 0 && (
					<Box sx={{
						width: 260,
						flexShrink: 0,
						borderRight: "1px solid",
						borderColor: "divider",
						overflowY: "auto",
						p: 2,
						bgcolor: "action.hover",
					}}>
						<Typography variant="caption" fontWeight={700} color="text.secondary"
							sx={{ textTransform: "uppercase", letterSpacing: 0.5 }}>
							Previous configs
						</Typography>
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
							{datasetKey !== "unknown" ? datasetKey.split("/").pop() : "this dataset"}
						</Typography>

						{history.map((entry) => (
							<Box key={entry.id} sx={{
								mb: 1.5,
								p: 1.5,
								borderRadius: 1.5,
								border: "1px solid",
								borderColor: "divider",
								bgcolor: "background.paper",
							}}>
								<Typography variant="caption" color="text.secondary" display="block">
									{new Date(entry.savedAt).toLocaleString()}
								</Typography>
								<Typography variant="body2" sx={{ mt: 0.5, mb: 1, fontSize: "0.75rem", color: "text.primary" }}>
									{summariseAssignments(entry.assignments)}
								</Typography>
								<Button size="small" variant="outlined" fullWidth
									onClick={() => handleLoad(entry)}>
									Load this config
								</Button>
							</Box>
						))}
					</Box>
				)}

				{/* ── Column assignment table ── */}
				<Box sx={{ flex: 1, overflowY: "auto", p: 2 }}>
					{!hasColumns ? (
						<Alert severity="info" sx={{ mt: 1 }}>
							No dataset columns found. Upload a dataset first.
						</Alert>
					) : (
						<>
							<Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2 }}>
								<Typography variant="body2" color="text.secondary">
									{columns.length} column{columns.length !== 1 ? "s" : ""} — assign a privacy technique to each
								</Typography>
								<Button size="small" onClick={resetAssignments} color="inherit">
									Reset all
								</Button>
							</Box>

							{columns.map((col) => {
								const tech = assignments[col] ?? "skip";
								const meta = TECH_MAP[tech];
								return (
									<Box key={col} sx={{
										display: "flex",
										alignItems: "center",
										gap: 2,
										mb: 1,
										p: 1.5,
										borderRadius: 1.5,
										border: "1px solid",
										borderColor: tech === "skip" ? "divider" : "primary.main",
										bgcolor: tech === "skip" ? "transparent" : "action.selected",
										transition: "all 0.15s",
									}}>
										<Typography variant="body2" fontWeight={600} sx={{ minWidth: 160, wordBreak: "break-word" }}>
											{col}
										</Typography>
										<FormControl size="small" sx={{ minWidth: 220 }}>
											<Select
												value={tech}
												onChange={(e) =>
													setAssignments((prev) => ({ ...prev, [col]: e.target.value as TechniqueKey }))
												}
											>
												{TECHNIQUES.map((t) => (
													<MenuItem key={t.value} value={t.value}>
														<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
															<Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: t.color, flexShrink: 0 }} />
															{t.label}
														</Box>
													</MenuItem>
												))}
											</Select>
										</FormControl>
										{tech !== "skip" && (
											<Chip
												size="small"
												label={meta?.label}
												sx={{ bgcolor: meta?.color, color: "#fff", fontSize: "0.68rem", height: 22 }}
											/>
										)}
									</Box>
								);
							})}
						</>
					)}
				</Box>
			</DialogContent>

			<DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
				<Button onClick={onClose} variant="outlined">Cancel</Button>
				<Button
					onClick={handleApply}
					variant="contained"
					disabled={!hasColumns || !hasAssignments}
					startIcon={<TuneIcon />}
				>
					Apply Configuration
				</Button>
			</DialogActions>
		</Dialog>
	);
};

export default ManualConfigModal;

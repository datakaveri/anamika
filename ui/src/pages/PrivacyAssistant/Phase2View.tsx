import { useState } from "react";
import {
	Alert,
	Box,
	Button,
	Chip,
	CircularProgress,
	Collapse,
	Divider,
	IconButton,
	MenuItem,
	Select,
	Tooltip,
	Typography,
} from "@mui/material";
import AccountTreeIcon from "@mui/icons-material/AccountTree";
import InfoIcon from "@mui/icons-material/Info";
import DownloadIcon from "@mui/icons-material/Download";
import ChatIcon from "@mui/icons-material/Chat";
import LinkIcon from "@mui/icons-material/Link";
import { useDispatch, useSelector } from "react-redux";
import {
	addChatMessage,
	getAllHierarchiesLoading,
	getHierarchies,
	getOverrides,
	getPhase1Result,
	getPhase2Result,
	getSessionId,
	runBuildAllHierarchies,
	runChat,
} from "@/store/privacyAssistant/privacyAssistantSlice";
import { getLocalDatasetPreviewRows } from "@/store/localDataset/localDatasetSlice";
import { TECHNIQUE_LABELS } from "@/types/privacyAssistantTypes";
import { techniqueInfoFor } from "@/components/pages/KAnonymization/techniqueInfo";
import HierarchiesPanel from "./HierarchiesPanel";

const CONFIDENCE_COLOR: Record<string, "error" | "warning" | "info"> = {
	high: "error",
	medium: "warning",
	low: "info",
};

const TECHNIQUE_COLOR: Record<string, "error" | "warning" | "info" | "success" | "default"> = {
	suppress: "error",
	hashing_with_salt: "info",
	encrypt: "success",
	masking: "warning",
	tokenization: "info",
	charcloak: "default",
	quasi_categorical: "warning",
	quasi_numerical: "warning",
	sensitive: "error",
};

const CHANGE_OPTIONS = [
	"suppress",
	"hashing_with_salt",
	"encrypt",
	"masking",
	"tokenization",
	"charcloak",
	"quasi_categorical",
	"quasi_numerical",
];

interface Phase2ViewProps {
	onOpenChat: () => void;
}

const ColumnPill = ({
	column,
	technique,
	isOverridden,
	phase1Reason,
	phase1Confidence,
	onSendChat,
}: {
	column: string;
	technique: string;
	isOverridden: boolean;
	phase1Reason?: string;
	phase1Confidence?: string;
	onSendChat: (msg: string) => void;
}) => {
	const [expanded, setExpanded] = useState(false);
	const info = techniqueInfoFor(technique);

	const chips = [
		{
			label: `Why ${technique}?`,
			msg: `Why was ${technique} suggested for ${column}?`,
		},
		{
			label: "What does it do?",
			msg: `Explain what ${technique} does to the actual data values in ${column}.`,
		},
	];

	return (
		<Box className="pa-column-pill-wrapper">
			{/*
			 * The click handler is on the wrapper, not the Chip.
			 *
			 * A Chip with onClick becomes MUI-"clickable", which darkens its fill on
			 * hover — very loud on the filled red `error` chips the suppress group
			 * uses, and it reads as a state change when all it does is expand a
			 * detail panel. pointerEvents:none keeps the chip out of hit-testing
			 * entirely, so no hover rule can apply and the click lands on the span.
			 */}
			<Box
				component="span"
				onClick={() => setExpanded((v) => !v)}
				sx={{ display: "inline-flex", cursor: "pointer" }}
			>
				<Chip
					label={column}
					size="small"
					color={TECHNIQUE_COLOR[technique] ?? "default"}
					sx={{
						pointerEvents: "none",
						fontWeight: 500,
						...(isOverridden && {
							outline: "2px solid",
							outlineOffset: 1,
						}),
					}}
				/>
			</Box>
			{isOverridden && (
				<Chip label="overridden" size="small" variant="outlined" sx={{ fontSize: "0.65rem", height: 16 }} />
			)}
			<Collapse in={expanded}>
				<Box className="pa-column-detail">
					<Box sx={{ display: "flex", alignItems: "center", gap: 0.25 }}>
						<Typography variant="caption" color="text.secondary" fontWeight={600}>
							{TECHNIQUE_LABELS[technique] ?? technique}
						</Typography>
						{info && (
							<Tooltip placement="top-start" title={info}>
								<IconButton size="small" sx={{ p: 0.25, color: "text.disabled" }}>
									<InfoIcon sx={{ fontSize: 14 }} />
								</IconButton>
							</Tooltip>
						)}
					</Box>
					{phase1Reason && (
						<Box sx={{ display: "flex", alignItems: "flex-start", gap: 0.75, mt: 0.5, mb: 0.25 }}>
							{phase1Confidence && (
								<Chip
									label={phase1Confidence}
									size="small"
									color={CONFIDENCE_COLOR[phase1Confidence] ?? "default"}
									sx={{ height: 16, fontSize: "0.65rem", flexShrink: 0 }}
								/>
							)}
							<Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.4 }}>
								{phase1Reason}
							</Typography>
						</Box>
					)}
					<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mt: 0.5 }}>
						{chips.map((chip) => (
							<Chip
								key={chip.label}
								label={chip.label}
								size="small"
								icon={<ChatIcon fontSize="small" />}
								onClick={() => onSendChat(chip.msg)}
								variant="outlined"
								sx={{ cursor: "pointer", fontSize: "0.7rem" }}
							/>
						))}
						<Select
							size="small"
							displayEmpty
							defaultValue=""
							onChange={(e) =>
								onSendChat(`Change the technique for ${column} from ${technique} to ${e.target.value}.`)
							}
							sx={{ fontSize: "0.72rem", height: 24, minWidth: 130 }}
							renderValue={() => "Change technique…"}
						>
							<MenuItem value="" disabled>
								Change to…
							</MenuItem>
							{CHANGE_OPTIONS.filter((o) => o !== technique).map((opt) => (
								<MenuItem key={opt} value={opt} sx={{ fontSize: "0.8rem" }}>
									{TECHNIQUE_LABELS[opt] ?? opt}
								</MenuItem>
							))}
						</Select>
					</Box>
				</Box>
			</Collapse>
		</Box>
	);
};

const TechniqueGroup = ({
	label,
	technique,
	columns,
	overriddenColumns,
	phase1Map,
	onSendChat,
}: {
	label: string;
	technique: string;
	columns: string[];
	overriddenColumns: Set<string>;
	phase1Map: Record<string, { reason?: string; confidence?: string }>;
	onSendChat: (msg: string) => void;
}) => {
	if (columns.length === 0) return null;
	// Same explanation the technique's own config panel shows, from the same
	// source — a suggestion the user cannot interrogate is a suggestion they
	// have to take on faith.
	const info = techniqueInfoFor(technique);
	return (
		<Box className="pa-technique-group">
			<Typography
				variant="subtitle2"
				fontWeight={600}
				sx={{ mb: 1, display: "flex", alignItems: "center" }}
			>
				{label}
				<Chip
					label={columns.length}
					size="small"
					sx={{ ml: 1, height: 18, fontSize: "0.7rem" }}
				/>
				{info && (
					<Tooltip placement="top-start" title={info}>
						<IconButton size="small" sx={{ ml: 0.25, p: 0.25, color: "text.disabled" }}>
							<InfoIcon sx={{ fontSize: 16 }} />
						</IconButton>
					</Tooltip>
				)}
			</Typography>
			<Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
				{columns.map((col) => (
					<ColumnPill
						key={col}
						column={col}
						technique={technique}
						isOverridden={overriddenColumns.has(col)}
						phase1Reason={phase1Map[col]?.reason}
						phase1Confidence={phase1Map[col]?.confidence}
						onSendChat={onSendChat}
					/>
				))}
			</Box>
		</Box>
	);
};


const Phase2View = ({ onOpenChat }: Phase2ViewProps) => {
	const dispatch = useDispatch();
	const phase2Result = useSelector(getPhase2Result);
	const phase1Result = useSelector(getPhase1Result);
	const overrides = useSelector(getOverrides);
	const hierarchies = useSelector(getHierarchies);
	const allHierarchiesLoading = useSelector(getAllHierarchiesLoading);
	const previewRows = useSelector(getLocalDatasetPreviewRows) as Record<string, unknown>[];
	const sessionId = useSelector(getSessionId);

	if (!phase2Result) return null;

	// Build phase1 reason map for inline "why" display per column
	const phase1Map: Record<string, { reason?: string; confidence?: string }> = {};
	phase1Result?.individual_candidates.forEach((c) => {
		phase1Map[c.column] = { reason: c.reason, confidence: c.confidence };
	});

	const handleSendChat = (msg: string) => {
		onOpenChat();
		dispatch(addChatMessage({ role: "user", content: msg }));
		if (sessionId) {
			dispatch(runChat({ sessionId, message: msg }) as any);
		}
	};

	// Build a flat column → technique map and apply overrides so the UI reflects them
	const colTechniqueMap: Record<string, string> = {};
	phase2Result.suppress.forEach((col) => { colTechniqueMap[col] = "suppress"; });
	phase2Result.hashing_with_salt.forEach((col) => { colTechniqueMap[col] = "hashing_with_salt"; });
	phase2Result.encrypt.flatMap((e) => Object.keys(e)).forEach((col) => { colTechniqueMap[col] = "encrypt"; });
	phase2Result.masking.forEach((m) => { colTechniqueMap[m.column] = "masking"; });
	phase2Result.tokenization.forEach((t) => { colTechniqueMap[t.column] = "tokenization"; });
	phase2Result.charcloak.forEach((col) => { colTechniqueMap[col] = "charcloak"; });
	phase2Result.quasi_identifiers.categorical.forEach((q) => { colTechniqueMap[q.column] = "quasi_categorical"; });
	phase2Result.quasi_identifiers.numerical.forEach((q) => { colTechniqueMap[q.column] = "quasi_numerical"; });
	phase2Result.sensitive.forEach((col) => { colTechniqueMap[col] = "sensitive"; });
	// Apply overrides
	const overriddenColumns = new Set(overrides.map((o) => o.column));
	overrides.forEach((o) => { colTechniqueMap[o.column] = o.new_action; });

	const getEffectiveCols = (technique: string) =>
		Object.entries(colTechniqueMap)
			.filter(([, t]) => t === technique)
			.map(([col]) => col);

	const buildConfigJson = () => {
		// Convert CategoricalHierarchy[] back to the lattice payload format.
		// Keys are lowercased because SKALD looks them up that way; a mixed-case
		// key silently reads as "no hierarchy" and collapses the column to "*".
		const categoricalHierarchiesPayload: Record<string, Record<string, string[]>> = {};
		hierarchies.forEach((h) => { categoricalHierarchiesPayload[h.column.toLowerCase()] = h.lattice; });

		const config: Record<string, unknown> = {
			suppress: getEffectiveCols("suppress"),
			hashing_with_salt: getEffectiveCols("hashing_with_salt"),
			encrypt: getEffectiveCols("encrypt"),
			masking: getEffectiveCols("masking"),
			tokenization: getEffectiveCols("tokenization"),
			charcloak: getEffectiveCols("charcloak"),
			quasi_identifiers: {
				categorical: getEffectiveCols("quasi_categorical").map((col) => ({ column: col })),
				numerical: getEffectiveCols("quasi_numerical").map((col) => ({ column: col, type: "range" })),
			},
			sensitive: getEffectiveCols("sensitive"),
			overrides,
		};
		if (Object.keys(categoricalHierarchiesPayload).length > 0) {
			config.categorical_hierarchies = categoricalHierarchiesPayload;
		}
		const blob = new Blob([JSON.stringify(config, null, 2)], { type: "application/json" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = "privacy_config.json";
		a.click();
		URL.revokeObjectURL(url);
	};

	const hasQuasi = getEffectiveCols("quasi_categorical").length > 0 || getEffectiveCols("quasi_numerical").length > 0;
	const categoricalQICols = getEffectiveCols("quasi_categorical");

	const handleGenerateHierarchies = () => {
		if (categoricalQICols.length === 0) return;
		const columns = categoricalQICols.map((col) => ({
			column: col,
			values: Array.from(
				new Set(previewRows.map((r) => String(r[col] ?? "")).filter(Boolean))
			),
		}));
		(dispatch as any)(runBuildAllHierarchies(columns));
	};

	return (
		<Box className="pa-phase-view">
			<Box className="pa-phase-header">
				<Box>
					<Typography variant="h5" fontWeight={700}>
						Suggested Privacy Techniques
					</Typography>
					<Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
						AI analysis complete. Click any column chip to see why it was assigned its technique.
					</Typography>
				</Box>
				<Box sx={{ display: "flex", gap: 1 }}>
					<Button variant="outlined" startIcon={<ChatIcon />} onClick={onOpenChat}>
						Ask assistant
					</Button>
					<Button variant="contained" startIcon={<DownloadIcon />} onClick={buildConfigJson}>
						Download Config JSON
					</Button>
				</Box>
			</Box>

			{Object.keys(phase2Result.derivative_columns).length > 0 && (
				<Alert severity="info" icon={<LinkIcon />} sx={{ mb: 2 }}>
					<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
						Derived column warnings
					</Typography>
					{Object.entries(phase2Result.derivative_columns).map(([col, info]) => (
						<Typography key={col} variant="body2">
							<strong>{col}</strong> is derived from <strong>{info.derived_from}</strong> — {info.note}
						</Typography>
					))}
				</Alert>
			)}

			{phase2Result.notes.length > 0 && (
				<Alert severity="info" sx={{ mb: 2 }}>
					{phase2Result.notes.join(" ")}
				</Alert>
			)}

			<Box sx={{ display: "flex", flexDirection: "column", gap: 2, mb: 3 }}>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.suppress}
					technique="suppress"
					columns={getEffectiveCols("suppress")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.hashing_with_salt}
					technique="hashing_with_salt"
					columns={getEffectiveCols("hashing_with_salt")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.encrypt}
					technique="encrypt"
					columns={getEffectiveCols("encrypt")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.masking}
					technique="masking"
					columns={getEffectiveCols("masking")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.tokenization}
					technique="tokenization"
					columns={getEffectiveCols("tokenization")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.charcloak}
					technique="charcloak"
					columns={getEffectiveCols("charcloak")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>

				{hasQuasi && (
					<>
						<Divider>
							<Chip label="Quasi-identifiers (K-anonymisation)" size="small" />
						</Divider>
						<TechniqueGroup
							label={TECHNIQUE_LABELS.quasi_categorical}
							technique="quasi_categorical"
							columns={getEffectiveCols("quasi_categorical")}
							overriddenColumns={overriddenColumns}
							phase1Map={phase1Map}
							onSendChat={handleSendChat}
						/>
						<TechniqueGroup
							label={TECHNIQUE_LABELS.quasi_numerical}
							technique="quasi_numerical"
							columns={getEffectiveCols("quasi_numerical")}
							overriddenColumns={overriddenColumns}
							phase1Map={phase1Map}
							onSendChat={handleSendChat}
						/>
						{/* Hierarchy generation — on-demand after suggest */}
						{categoricalQICols.length > 0 && (
							<>
								<Divider sx={{ my: 1.5 }} />
								{hierarchies.length === 0 && !allHierarchiesLoading && (
									<Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
										<Button
											variant="outlined"
											size="small"
											startIcon={<AccountTreeIcon />}
											onClick={handleGenerateHierarchies}
											disabled={previewRows.length === 0}
											sx={{ textTransform: "none", fontWeight: 600 }}
										>
											Generate hierarchies
										</Button>
										<Typography variant="caption" color="text.secondary">
											{previewRows.length === 0
												? "Upload a dataset to generate generalisation hierarchies for categorical columns."
												: `Builds generalisation hierarchies for ${categoricalQICols.length} categorical column${categoricalQICols.length !== 1 ? "s" : ""} via LLM — may take a few seconds.`}
										</Typography>
									</Box>
								)}
								{allHierarchiesLoading && (
									<Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
										<CircularProgress size={18} />
										<Typography variant="body2" color="text.secondary">
											Building generalisation hierarchies…
										</Typography>
									</Box>
								)}
								{hierarchies.length > 0 && !allHierarchiesLoading && (
									<HierarchiesPanel />
								)}
							</>
						)}
					</>
				)}

				<TechniqueGroup
					label={TECHNIQUE_LABELS.sensitive}
					technique="sensitive"
					columns={getEffectiveCols("sensitive")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
			</Box>

			{overrides.length > 0 && (
				<Alert severity="success" sx={{ mb: 2 }}>
					<Typography variant="body2" fontWeight={600}>
						{overrides.length} override{overrides.length !== 1 ? "s" : ""} applied via chat
					</Typography>
					{overrides.map((o, i) => (
						<Typography key={i} variant="body2">
							{o.column}: {o.original_action} → {o.new_action} — {o.reason}
						</Typography>
					))}
				</Alert>
			)}

			<Box sx={{ display: "flex", justifyContent: "flex-end" }}>
				<Button variant="contained" size="large" startIcon={<DownloadIcon />} onClick={buildConfigJson}>
					Download Config JSON
				</Button>
			</Box>
		</Box>
	);
};

export default Phase2View;

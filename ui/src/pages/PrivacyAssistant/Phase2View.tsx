import { useState } from "react";
import {
	Alert,
	Box,
	Button,
	Chip,
	Collapse,
	Divider,
	IconButton,
	MenuItem,
	Select,
	Tooltip,
	Typography,
	useTheme,
} from "@mui/material";
import InfoIcon from "@mui/icons-material/Info";
import DownloadIcon from "@mui/icons-material/Download";
import ChatIcon from "@mui/icons-material/Chat";
import LinkIcon from "@mui/icons-material/Link";
import { useDispatch, useSelector } from "react-redux";
import {
	addChatMessage,
	getHierarchies,
	getOverrides,
	getPhase1Result,
	getPhase2Result,
	getSessionId,
	runChat,
} from "@/store/privacyAssistant/privacyAssistantSlice";
import {
	getLocalDatasetFormat,
	getLocalDatasetPreviewRows,
} from "@/store/localDataset/localDatasetSlice";
import { sendableTags } from "@/utils/dicomTagsForAssistant";
import { TECHNIQUE_LABELS } from "@/types/privacyAssistantTypes";
import { techniqueInfoFor } from "@/components/pages/KAnonymization/techniqueInfo";
import {
	TIER_COLOR,
	tierBg,
	tierInk,
	tierChipSx,
	tierOfTechnique,
	type TierKey,
} from "@/components/pages/KAnonymization/sensitivityTiers";
import HierarchiesPanel from "./HierarchiesPanel";

const CONFIDENCE_COLOR: Record<string, "error" | "warning" | "info"> = {
	high: "error",
	medium: "warning",
	low: "info",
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

/**
 * The four sensitivity tiers, keyed to the techniques that land a column in
 * each — the same red → orange → yellow → teal breakdown the configuration
 * page opens with, so the classification approved here is the one the user
 * meets on the next screen rather than a second, differently-worded one.
 *
 * `sensitive` sits in the top tier alongside `suppress`: those are the columns
 * the assistant marked as the sensitive attribute itself (the diagnosis, the
 * caste), which is the most sensitive thing in the file even though nothing is
 * done to it — l-diversity protects it by generalising everything around it.
 * Its own "exclude from sharing" group is not rendered for now, so this card is
 * the only place those columns are named; they are still written to the
 * downloaded config.
 */
const TIER_TECHNIQUES: Record<TierKey, string[]> = {
	high: ["suppress", "sensitive", "free_text_anonymization"],
	moderate: ["hashing_with_salt", "encrypt", "masking", "tokenization", "charcloak"],
	indirect: ["quasi_categorical", "quasi_numerical"],
	insensitive: [],
};

const TIER_META: Array<{ key: TierKey; label: string; description: string }> = [
	{
		key: "high",
		label: "Highly Sensitive",
		description: "Direct identifiers, sensitive attributes & free text",
	},
	{
		key: "moderate",
		label: "Moderately Sensitive",
		description: "Hashing, encryption, masking & tokenisation",
	},
	{
		key: "indirect",
		label: "Indirectly Sensitive",
		description: "Quasi-identifiers, generalised for K-anonymisation",
	},
	{
		key: "insensitive",
		label: "Insensitive",
		description: "Released unchanged — no technique suggested",
	},
];

/** A column chip on a tier card: the tier's own colour, lightly filled. */
const cardChipSx = (tier: TierKey, isDark: boolean) => ({
	borderColor: `${TIER_COLOR[tier]}66`,
	color: tierInk(tier, isDark),
	// A translucent white lifts the chip off the card's tint in light mode and
	// would do the opposite here, so it flips to a translucent white at the low
	// alpha the rest of the dark theme uses for a raised surface.
	background: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(255, 255, 255, 0.7)",
	fontWeight: 600,
});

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
	const isDark = useTheme().palette.mode === "dark";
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
			 * hover — very loud on a filled chip, and it reads as a state change when
			 * all it does is expand a detail panel. pointerEvents:none keeps the chip
			 * out of hit-testing entirely, so no hover rule can apply and the click
			 * lands on the span.
			 */}
			<Box
				component="span"
				onClick={() => setExpanded((v) => !v)}
				sx={{ display: "inline-flex", cursor: "pointer" }}
			>
				{/*
				 * Coloured by sensitivity tier, not by technique.
				 *
				 * The palette colours these used to take (info blue for hashing,
				 * success green for encryption) said nothing the reader could connect
				 * to the four boxes at the top of the page — green for a column the
				 * red box was counting. Now the chip, its group and the box it belongs
				 * to are one colour.
				 */}
				<Chip
					label={column}
					size="small"
					variant="outlined"
					sx={{
						...tierChipSx(technique, isDark),
						pointerEvents: "none",
						...(isOverridden && {
							outline: `2px solid ${TIER_COLOR[tierOfTechnique(technique)]}`,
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
	const isDark = useTheme().palette.mode === "dark";
	if (columns.length === 0) return null;
	// Same explanation the technique's own config panel shows, from the same
	// source — a suggestion the user cannot interrogate is a suggestion they
	// have to take on faith.
	const info = techniqueInfoFor(technique);
	const tier = tierOfTechnique(technique);
	return (
		// The left rule is the thread back to the tier box at the top of the page,
		// and the same one the configuration page draws down the side of each
		// technique panel.
		<Box
			className="pa-technique-group"
			sx={{ borderLeft: `4px solid ${TIER_COLOR[tier]}` }}
		>
			<Typography
				variant="subtitle2"
				fontWeight={600}
				sx={{ mb: 1, display: "flex", alignItems: "center", color: tierInk(tier, isDark) }}
			>
				{label}
				<Chip
					label={columns.length}
					size="small"
					sx={{
						ml: 1,
						height: 18,
						fontSize: "0.7rem",
						background: TIER_COLOR[tier],
						color: "#fff",
						fontWeight: 700,
					}}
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
	const isDark = useTheme().palette.mode === "dark";
	const phase2Result = useSelector(getPhase2Result);
	const phase1Result = useSelector(getPhase1Result);
	const overrides = useSelector(getOverrides);
	const hierarchies = useSelector(getHierarchies);
	const previewRows = useSelector(getLocalDatasetPreviewRows) as Record<string, unknown>[];
	const datasetFormat = useSelector(getLocalDatasetFormat);
	const sessionId = useSelector(getSessionId);

	// null = no filter, every technique group is listed. Clicking a tier card
	// narrows the list below to that tier, the same way the configuration page's
	// cards swap in one tier's panels instead of stacking all of them.
	const [activeTier, setActiveTier] = useState<TierKey | null>(null);

	if (!phase2Result) return null;

	// Build phase1 reason map for inline "why" display per column
	const phase1Map: Record<string, { reason?: string; confidence?: string }> = {};
	phase1Result?.individual_candidates.forEach((c) => {
		phase1Map[c.column] = { reason: c.reason, confidence: c.confidence };
	});
	// Phase 2 explains its own choices for the confirmed identifiers. Used only
	// where Phase 1 said nothing, so the "why" on a pill stays the earlier,
	// column-level reason when there is one.
	Object.entries(phase2Result.key_identifier_techniques ?? {}).forEach(([col, entries]) => {
		const reason = entries?.[0]?.reason;
		if (reason && !phase1Map[col]?.reason) {
			phase1Map[col] = { ...phase1Map[col], reason };
		}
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
	/*
	 * `key_identifier_techniques` is deliberately NOT read as an assignment. It is
	 * a menu of options per column — the live grievance response offers
	 * `Name -> [suppress, hash, charcloak]` — so taking entry [0] picks one of
	 * three alternatives at random and calls it a decision. Worse, it lists
	 * `District` and `S.No`, both of which that same response puts in
	 * `not_anonymized`; seeding from it tokenised two columns the service
	 * explicitly said to leave alone. The top-level buckets are the assignment.
	 * Its `reason` text is still used below, for display only.
	 */
	phase2Result.suppress.forEach((col) => { colTechniqueMap[col] = "suppress"; });
	phase2Result.hashing_with_salt.forEach((col) => { colTechniqueMap[col] = "hashing_with_salt"; });
	phase2Result.encrypt.flatMap((e) => Object.keys(e)).forEach((col) => { colTechniqueMap[col] = "encrypt"; });
	phase2Result.masking.forEach((m) => { colTechniqueMap[m.column] = "masking"; });
	phase2Result.tokenization.forEach((t) => { colTechniqueMap[t.column] = "tokenization"; });
	phase2Result.charcloak.forEach((col) => { colTechniqueMap[col] = "charcloak"; });
	(phase2Result.free_text_anonymization ?? []).forEach((col) => { colTechniqueMap[col] = "free_text_anonymization"; });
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

	/**
	 * Columns the suggestion never names are released as they are, and that is
	 * worth counting: a column absent from every group reads as an oversight
	 * until you can see it was a decision. Taken from the preview rather than
	 * the result, which only lists what it classified.
	 */
	const previewRow = (previewRows?.[0] ?? {}) as Record<string, unknown>;
	const allColumns =
		datasetFormat === "dicom" ? sendableTags(previewRow) : Object.keys(previewRow);
	const classifiedColumns = new Set(Object.keys(colTechniqueMap));
	const untouchedColumns = allColumns.filter((col) => !classifiedColumns.has(col));

	const tierColumns = (key: TierKey) =>
		key === "insensitive"
			? untouchedColumns
			: TIER_TECHNIQUES[key].flatMap((technique) => getEffectiveCols(technique));

	// TechniqueGroup renders nothing for an empty list, so emptying the columns
	// is all it takes to hide a group that is outside the selected tier.
	const visibleCols = (technique: string) =>
		!activeTier || TIER_TECHNIQUES[activeTier].includes(technique)
			? getEffectiveCols(technique)
			: [];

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
			free_text_anonymization: getEffectiveCols("free_text_anonymization"),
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

	const hasDerivative = Object.keys(phase2Result.derivative_columns).length > 0;
	const hasAside = hasDerivative || phase2Result.notes.length > 0;

	const hasQuasi = getEffectiveCols("quasi_categorical").length > 0 || getEffectiveCols("quasi_numerical").length > 0;


	return (
		<Box className="pa-phase-view">
			{/*
			 * Sensitivity summary, the same four boxes the configuration page opens
			 * with. Clicking one narrows the groups below to that tier; clicking it
			 * again clears the filter.
			 */}
			<Box sx={{ display: "flex", flexWrap: "wrap", gap: 2, mb: 3 }}>
				{TIER_META.map((tier) => {
					const columns = tierColumns(tier.key);
					const isActive = activeTier === tier.key;
					return (
						<Box
							key={tier.key}
							onClick={() => setActiveTier(isActive ? null : tier.key)}
							sx={{
								// Basis 0 rather than a wide one: four boxes sized from a
								// 260px starting point overflow the row and wrap, where
								// growing from zero lets them share it evenly.
								flex: "1 1 0",
								minWidth: 205,
								cursor: "pointer",
								borderRadius: "18px",
								p: 2,
								background: tierBg(tier.key, isDark),
								border: `2px solid ${
									isActive ? TIER_COLOR[tier.key] : `${TIER_COLOR[tier.key]}40`
								}`,
								boxShadow: isActive ? `0 6px 18px ${TIER_COLOR[tier.key]}33` : "none",
								transition: "transform 0.15s ease, box-shadow 0.15s ease",
								"&:hover": { transform: "translateY(-2px)" },
							}}
						>
							<Chip
								label={columns.length}
								size="small"
								sx={{ background: TIER_COLOR[tier.key], color: "#fff", fontWeight: 700, mb: 1 }}
							/>
							<Typography variant="subtitle1" fontWeight={700} sx={{ color: tierInk(tier.key, isDark) }}>
								{tier.label}
							</Typography>
							{/*
							 * The cards used to keep their near-white fill in both themes,
							 * with explicit slate ink here so the text stayed readable on it.
							 * That traded unreadable text for four bright blocks at the top
							 * of a dark page — so the fill is now tinted per theme
							 * (TIER_BG_DARK) and the text can go back to the theme's own.
							 */}
							<Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>
								{columns.length} column{columns.length === 1 ? "" : "s"} — {tier.description}
							</Typography>
							<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
								{columns.slice(0, 5).map((col) => (
									<Chip key={col} label={col} size="small" variant="outlined" sx={cardChipSx(tier.key, isDark)} />
								))}
								{columns.length > 5 && (
									<Chip
										label={`+${columns.length - 5}`}
										size="small"
										variant="outlined"
										sx={cardChipSx(tier.key, isDark)}
									/>
								)}
							</Box>
						</Box>
					);
				})}
			</Box>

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

			<Box
				sx={{
					display: "flex",
					flexDirection: { xs: "column", md: "row" },
					alignItems: "flex-start",
					gap: 2.5,
				}}
			>
			<Box sx={{ flex: 1, minWidth: 0, width: "100%" }}>
			<Box sx={{ display: "flex", flexDirection: "column", gap: 2, mb: 3 }}>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.suppress}
					technique="suppress"
					columns={visibleCols("suppress")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.hashing_with_salt}
					technique="hashing_with_salt"
					columns={visibleCols("hashing_with_salt")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.encrypt}
					technique="encrypt"
					columns={visibleCols("encrypt")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.masking}
					technique="masking"
					columns={visibleCols("masking")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.tokenization}
					technique="tokenization"
					columns={visibleCols("tokenization")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.charcloak}
					technique="charcloak"
					columns={visibleCols("charcloak")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>
				<TechniqueGroup
					label={TECHNIQUE_LABELS.free_text_anonymization}
					technique="free_text_anonymization"
					columns={visibleCols("free_text_anonymization")}
					overriddenColumns={overriddenColumns}
					phase1Map={phase1Map}
					onSendChat={handleSendChat}
				/>

				{/* The hierarchy controls belong to the quasi-identifier tier, so they
				    follow the same filter the groups do — otherwise picking another
				    tier leaves a stray divider and a Generate button sitting under
				    an empty list. */}
				{hasQuasi && (!activeTier || activeTier === "indirect") && (
					<>
						<TechniqueGroup
							label={TECHNIQUE_LABELS.quasi_categorical}
							technique="quasi_categorical"
							columns={visibleCols("quasi_categorical")}
							overriddenColumns={overriddenColumns}
							phase1Map={phase1Map}
							onSendChat={handleSendChat}
						/>
						<TechniqueGroup
							label={TECHNIQUE_LABELS.quasi_numerical}
							technique="quasi_numerical"
							columns={visibleCols("quasi_numerical")}
							overriddenColumns={overriddenColumns}
							phase1Map={phase1Map}
							onSendChat={handleSendChat}
						/>
						{/*
						 * No "Generate hierarchies" button: building them is a second
						 * round trip through the LLM, offered at the moment the user is
						 * reading the suggestions they just waited for. A set that
						 * already exists — restored with a saved session — still shows.
						 */}
						{hierarchies.length > 0 && (
							<>
								<Divider sx={{ my: 1.5 }} />
								<HierarchiesPanel />
							</>
						)}
					</>
				)}

				{/* Untouched columns have no technique group of their own, so the
				    Insensitive tier lists them here when it is the one selected. */}
				{activeTier === "insensitive" && (
					<Box
						className="pa-technique-group"
						sx={{ borderLeft: `4px solid ${TIER_COLOR.insensitive}` }}
					>
						<Typography
							variant="subtitle2"
							fontWeight={600}
							sx={{ mb: 1, color: tierInk("insensitive", isDark) }}
						>
							Released unchanged
							<Chip
								label={untouchedColumns.length}
								size="small"
								sx={{
									ml: 1,
									height: 18,
									fontSize: "0.7rem",
									background: TIER_COLOR.insensitive,
									color: "#fff",
									fontWeight: 700,
								}}
							/>
						</Typography>
						{untouchedColumns.length === 0 ? (
							<Typography variant="caption" color="text.secondary">
								Every column in this dataset was assigned a technique.
							</Typography>
						) : (
							<Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
								{untouchedColumns.map((col) => (
									<Chip
										key={col}
										label={col}
										size="small"
										variant="outlined"
										sx={cardChipSx("insensitive", isDark)}
									/>
								))}
							</Box>
						)}
					</Box>
				)}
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

			{/*
			 * Caveats column. These are read-once notes rather than things to act
			 * on, and stacked above the technique groups they pushed the actual
			 * suggestions below the fold on any dataset with more than a handful of
			 * columns. Rendered only when there is something to say, so the groups
			 * keep the full width otherwise.
			 */}
			{hasAside && (
				<Box
					sx={{
						flex: { md: "0 0 320px" },
						width: { xs: "100%", md: 320 },
						position: { md: "sticky" },
						top: 0,
						display: "flex",
						flexDirection: "column",
						gap: 2,
					}}
				>
					{hasDerivative && (
						<Alert severity="info" icon={<LinkIcon />}>
							<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
								Derived column warnings
							</Typography>
							{Object.entries(phase2Result.derivative_columns).map(([col, info]) => (
								<Typography key={col} variant="body2" sx={{ mb: 0.5 }}>
									<strong>{col}</strong> is derived from <strong>{info.derived_from}</strong> —{" "}
									{info.note}
								</Typography>
							))}
						</Alert>
					)}

					{phase2Result.notes.length > 0 && (
						<Alert severity="info">
							<Typography variant="body2">{phase2Result.notes.join(" ")}</Typography>
						</Alert>
					)}
				</Box>
			)}
			</Box>
		</Box>
	);
};

export default Phase2View;

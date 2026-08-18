import { useState } from "react";
import {
	Alert,
	Box,
	Button,
	Chip,
	CircularProgress,
	Collapse,
	IconButton,
	MenuItem,
	Select,
	TextField,
	Tooltip,
	Typography,
} from "@mui/material";
import AccountTreeIcon from "@mui/icons-material/AccountTree";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import EditIcon from "@mui/icons-material/Edit";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SaveIcon from "@mui/icons-material/Save";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { useDispatch, useSelector } from "react-redux";
import { CategoricalHierarchy, HierarchyLattice } from "@/types/privacyAssistantTypes";
import {
	getHierarchies,
	getHierarchyRefining,
	runBuildHierarchy,
	updateHierarchy,
} from "@/store/privacyAssistant/privacyAssistantSlice";
import { getLocalDatasetPreviewRows } from "@/store/localDataset/localDatasetSlice";

// ── Helpers ────────────────────────────────────────────────────────────────────

const getUniqueValues = (rows: Record<string, unknown>[], column: string): string[] =>
	Array.from(new Set(rows.map((r) => String(r[column] ?? "")).filter(Boolean)));

// Derive display groups from lattice: group raw values by their level-0 generalisation.
// The "*" key is the catch-all — shown as "Other (catch-all)".
const deriveGroups = (lattice: HierarchyLattice): Array<{ label: string; values: string[] }> => {
	if (!lattice || typeof lattice !== "object") return [];
	const groupMap: Record<string, string[]> = {};
	for (const [rawValue, levels] of Object.entries(lattice)) {
		const groupLabel = levels[0] ?? rawValue;
		if (!groupMap[groupLabel]) groupMap[groupLabel] = [];
		groupMap[groupLabel].push(rawValue);
	}
	return Object.entries(groupMap).map(([label, values]) => ({ label, values }));
};

// ── Coverage badge ─────────────────────────────────────────────────────────────

const CoverageBadge = ({ coverage }: { coverage: "complete" | "partial" }) =>
	coverage === "complete" ? (
		<Chip
			icon={<CheckCircleIcon sx={{ fontSize: "14px !important" }} />}
			label="complete"
			size="small"
			color="success"
			variant="outlined"
			sx={{ height: 20, fontSize: "0.68rem" }}
		/>
	) : (
		<Chip
			icon={<WarningAmberIcon sx={{ fontSize: "14px !important" }} />}
			label="partial"
			size="small"
			color="warning"
			variant="outlined"
			sx={{ height: 20, fontSize: "0.68rem" }}
		/>
	);

// ── Tree view (read-only) ──────────────────────────────────────────────────────

const HierarchyTree = ({ lattice }: { lattice: HierarchyLattice }) => {
	const groups = deriveGroups(lattice);
	const levels = Object.values(lattice)[0]?.length ?? 0;

	return (
		<Box sx={{ pl: 1 }}>
			{levels > 0 && (
				<Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
					{levels} generalisation level{levels !== 1 ? "s" : ""}
					{" · "}
					{Object.keys(lattice).filter((k) => k !== "*").length} explicit value{Object.keys(lattice).filter((k) => k !== "*").length !== 1 ? "s" : ""}
					{"*" in lattice && " + catch-all"}
				</Typography>
			)}
			{groups.map((group, gi) => (
				<Box key={gi} sx={{ mb: 1 }}>
					<Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mb: 0.5 }}>
						<Box sx={{
							width: 8, height: 8,
							bgcolor: group.values.includes("*") ? "warning.main" : "primary.main",
							borderRadius: "50%", flexShrink: 0,
						}} />
						<Typography variant="body2" fontWeight={600} sx={{ fontSize: "0.8rem" }}>
							{group.label}
						</Typography>
						{group.values.includes("*") && (
							<Chip label="catch-all" size="small" color="warning" variant="outlined"
								sx={{ height: 16, fontSize: "0.6rem" }} />
						)}
					</Box>
					<Box sx={{ pl: 2.5, display: "flex", flexWrap: "wrap", gap: 0.5, mb: 0.5 }}>
						{group.values.filter((v) => v !== "*").map((v, vi) => (
							<Chip key={vi} label={v} size="small" variant="outlined"
								sx={{ height: 20, fontSize: "0.7rem" }} />
						))}
						{group.values.includes("*") && (
							<Chip label="any other value" size="small" variant="outlined"
								sx={{ height: 20, fontSize: "0.7rem", fontStyle: "italic", opacity: 0.7 }} />
						)}
					</Box>
				</Box>
			))}
		</Box>
	);
};

// ── Inline editor ──────────────────────────────────────────────────────────────

interface HierarchyEditorProps {
	hierarchy: CategoricalHierarchy;
	onSave: (updated: CategoricalHierarchy) => void;
	onCancel: () => void;
}

const HierarchyEditor = ({ hierarchy, onSave, onCancel }: HierarchyEditorProps) => {
	// Editable copy of the lattice
	const [lattice, setLattice] = useState<HierarchyLattice>(() =>
		Object.fromEntries(Object.entries(hierarchy.lattice).map(([k, v]) => [k, [...v]]))
	);

	// All explicit group names at level 0 (excluding "*" entries and the wildcard key)
	const allGroups = Array.from(
		new Set(Object.values(lattice).map((levels) => levels[0]).filter(Boolean))
	);

	// Rename a group: replace all level-0 occurrences
	const renameGroup = (oldLabel: string, newLabel: string) => {
		if (!newLabel.trim() || newLabel === oldLabel) return;
		setLattice((prev) => {
			const next: HierarchyLattice = {};
			for (const [rawVal, levels] of Object.entries(prev)) {
				next[rawVal] = levels.map((l, i) => (i === 0 && l === oldLabel ? newLabel : l));
			}
			return next;
		});
	};

	// Move a raw value to a different level-0 group
	const moveValue = (rawValue: string, targetGroup: string) => {
		setLattice((prev) => ({
			...prev,
			[rawValue]: prev[rawValue].map((l, i) => (i === 0 ? targetGroup : l)),
		}));
	};

	const handleSave = () => {
		const updatedCoverage = ("*" in lattice ? "partial" : "complete") as "partial" | "complete";
		onSave({ ...hierarchy, lattice, coverage: updatedCoverage });
	};

	// Explicit entries (non-wildcard keys)
	const explicitEntries = Object.entries(lattice).filter(([k]) => k !== "*");
	// Unique group names derived from current lattice
	const currentGroups = Array.from(new Set(Object.values(lattice).map((l) => l[0]).filter(Boolean)));

	return (
		<Box sx={{ pl: 1 }}>
			{/* Rename groups */}
			<Typography variant="caption" fontWeight={700} color="text.secondary"
				sx={{ display: "block", mb: 1, textTransform: "uppercase", fontSize: "0.65rem" }}>
				Rename groups
			</Typography>
			<Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 2 }}>
				{allGroups.map((grp) => (
					<TextField
						key={grp}
						size="small"
						defaultValue={grp}
						onBlur={(e) => renameGroup(grp, e.target.value)}
						sx={{ width: 180 }}
						inputProps={{ style: { fontSize: "0.8rem", fontWeight: 600 } }}
					/>
				))}
			</Box>

			{/* Move values between groups */}
			<Typography variant="caption" fontWeight={700} color="text.secondary"
				sx={{ display: "block", mb: 1, textTransform: "uppercase", fontSize: "0.65rem" }}>
				Assign values to groups
			</Typography>
			{explicitEntries.map(([rawVal, levels]) => (
				<Box key={rawVal} sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 0.75 }}>
					<Chip label={rawVal} size="small" variant="outlined"
						sx={{ minWidth: 80, fontSize: "0.72rem", fontFamily: "monospace" }} />
					<Select
						size="small"
						value={levels[0] ?? ""}
						onChange={(e) => moveValue(rawVal, e.target.value)}
						sx={{ fontSize: "0.75rem", height: 28, minWidth: 160 }}
					>
						{currentGroups.map((g) => (
							<MenuItem key={g} value={g} sx={{ fontSize: "0.8rem" }}>{g}</MenuItem>
						))}
					</Select>
				</Box>
			))}
			{"*" in lattice && (
				<Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
					Catch-all <code>*</code> → <strong>{lattice["*"]?.[0]}</strong> (unmapped values)
				</Typography>
			)}

			<Box sx={{ display: "flex", gap: 1, mt: 2 }}>
				<Button size="small" variant="contained" startIcon={<SaveIcon />} onClick={handleSave}>
					Save changes
				</Button>
				<Button size="small" variant="outlined" onClick={onCancel}>
					Cancel
				</Button>
			</Box>
		</Box>
	);
};

// ── Single hierarchy card ──────────────────────────────────────────────────────

const HierarchyCard = ({
	hierarchy,
	refining,
	previewRows,
}: {
	hierarchy: CategoricalHierarchy;
	refining: boolean;
	previewRows: Record<string, unknown>[];
}) => {
	const dispatch = useDispatch();
	const [expanded, setExpanded] = useState(false);
	const [editing, setEditing] = useState(false);
	const [refineError, setRefineError] = useState<string | null>(null);

	const handleRefine = async () => {
		setRefineError(null);
		const values = getUniqueValues(previewRows, hierarchy.column);
		if (values.length === 0) {
			setRefineError("No values found for this column in the uploaded dataset.");
			return;
		}
		try {
			await (dispatch as any)(runBuildHierarchy({ column: hierarchy.column, values }));
		} catch {
			setRefineError("Refinement failed — middleware may be unavailable.");
		}
	};

	const handleSaveEdit = (updated: CategoricalHierarchy) => {
		dispatch(updateHierarchy(updated));
		setEditing(false);
	};

	const explicitCount = Object.keys(hierarchy.lattice).filter((k) => k !== "*").length;
	const groupCount = deriveGroups(hierarchy.lattice).length;

	return (
		<Box sx={{
			border: "1px solid",
			borderColor: hierarchy.coverage === "partial" ? "warning.main" : "divider",
			borderRadius: 2,
			overflow: "hidden",
			mb: 1.5,
			opacity: refining ? 0.65 : 1,
			transition: "opacity 0.2s",
		}}>
			{/* Card header */}
			<Box
				sx={{
					px: 2, py: 1,
					display: "flex", alignItems: "center", gap: 1,
					bgcolor: hierarchy.coverage === "partial" ? "rgba(245,158,11,0.07)" : "action.hover",
					cursor: "pointer", userSelect: "none",
					"&:hover": { bgcolor: hierarchy.coverage === "partial" ? "rgba(245,158,11,0.13)" : "action.selected" },
				}}
				onClick={() => { if (!editing) setExpanded((v) => !v); }}
			>
				<AccountTreeIcon sx={{ fontSize: 16, color: "text.secondary", flexShrink: 0 }} />
				<Typography variant="body2" fontWeight={700} sx={{ flex: 1 }}>{hierarchy.column}</Typography>
				<CoverageBadge coverage={hierarchy.coverage} />
				<Chip label={`${groupCount} group${groupCount !== 1 ? "s" : ""}`} size="small"
					sx={{ height: 18, fontSize: "0.65rem" }} />
				<Chip label={`${explicitCount} values`} size="small" variant="outlined"
					sx={{ height: 18, fontSize: "0.65rem" }} />

				{/* Refine button — partial only */}
				{hierarchy.coverage === "partial" && !refining && (
					<Tooltip title="Rebuild hierarchy from full column value set in the uploaded dataset">
						<Button size="small" variant="outlined" color="warning"
							startIcon={<AutoFixHighIcon sx={{ fontSize: 14 }} />}
							onClick={(e) => { e.stopPropagation(); handleRefine(); }}
							sx={{ fontSize: "0.7rem", height: 24, px: 1, textTransform: "none" }}>
							Refine
						</Button>
					</Tooltip>
				)}
				{refining && <CircularProgress size={16} color="warning" />}

				{/* Edit toggle */}
				{!refining && (
					<Tooltip title={editing ? "Cancel edit" : "Edit groupings"}>
						<IconButton size="small"
							onClick={(e) => { e.stopPropagation(); setEditing((v) => !v); setExpanded(true); }}
							color={editing ? "primary" : "default"}>
							<EditIcon sx={{ fontSize: 16 }} />
						</IconButton>
					</Tooltip>
				)}

				<IconButton size="small" onClick={(e) => { e.stopPropagation(); setExpanded((v) => !v); }}>
					{expanded ? <ExpandLessIcon sx={{ fontSize: 16 }} /> : <ExpandMoreIcon sx={{ fontSize: 16 }} />}
				</IconButton>
			</Box>

			{/* Expandable body */}
			<Collapse in={expanded}>
				<Box sx={{ px: 2, py: 1.5 }}>
					{refineError && (
						<Alert severity="error" sx={{ mb: 1.5, py: 0.5, fontSize: "0.78rem" }}
							onClose={() => setRefineError(null)}>
							{refineError}
						</Alert>
					)}
					{editing ? (
						<HierarchyEditor
							hierarchy={hierarchy}
							onSave={handleSaveEdit}
							onCancel={() => setEditing(false)}
						/>
					) : (
						<HierarchyTree lattice={hierarchy.lattice} />
					)}
				</Box>
			</Collapse>
		</Box>
	);
};

// ── Panel (entry point) ────────────────────────────────────────────────────────

const HierarchiesPanel = () => {
	const hierarchies = useSelector(getHierarchies);
	const refiningColumns = useSelector(getHierarchyRefining);
	const previewRows = useSelector(getLocalDatasetPreviewRows) as Record<string, unknown>[];

	if (hierarchies.length === 0) return null;

	const partialCount = hierarchies.filter((h) => h.coverage === "partial").length;

	return (
		<Box>
			<Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
				<AccountTreeIcon color="primary" sx={{ fontSize: 18 }} />
				<Typography variant="subtitle2" fontWeight={700}>
					Generalisation Hierarchies
				</Typography>
				<Chip label={hierarchies.length} size="small" sx={{ height: 18, fontSize: "0.7rem" }} />
				{partialCount > 0 && (
					<Chip label={`${partialCount} partial`} size="small" color="warning" variant="outlined"
						sx={{ height: 18, fontSize: "0.68rem" }} />
				)}
			</Box>

			{partialCount > 0 && (
				<Alert severity="warning" sx={{ mb: 1.5, py: 0.5, fontSize: "0.78rem" }}>
					Partial hierarchies use a catch-all <code>*</code> for values not explicitly listed.
					Click <strong>Refine</strong> to rebuild from the full value set in your uploaded dataset.
				</Alert>
			)}

			{hierarchies.map((h) => (
				<HierarchyCard
					key={h.column}
					hierarchy={h}
					refining={refiningColumns.includes(h.column)}
					previewRows={previewRows}
				/>
			))}
		</Box>
	);
};

export default HierarchiesPanel;

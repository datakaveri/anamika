/**
 * FHIR Bundle configuration: pick Level 1, 2 or 3 from the data owner's sheet,
 * optionally per block, then search any FHIR element and change its technique.
 *
 * Kailash, 2026-11-22. The levels come from the sheet "FHIR anonymisation"
 * (fhirLevels.generated.ts). Which SKALD paths each field reaches is in
 * fhirPathMap.ts. Everything this panel shows is computed by resolveFhir, the
 * same function that builds the config, so what you see is what runs.
 */
import { useMemo, useState } from "react";
import {
	Alert,
	Box,
	Button,
	Chip,
	FormControlLabel,
	InputAdornment,
	MenuItem,
	Paper,
	Select,
	Switch,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	TextField,
	ToggleButton,
	ToggleButtonGroup,
	Tooltip,
	Typography,
	useTheme,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { FHIR_BLOCKS, FHIR_SHEET_ROWS, type FhirTechnique } from "@/utils/fhirLevels.generated";
import {
	resolveFhir,
	TECHNIQUE_LABEL,
	type FhirLevel,
	type FhirSelection,
	type ResolvedFhirRow,
} from "@/utils/fhirConfig";
import { tierChipSx } from "../sensitivityTiers";

const LEVEL_TEXT: Record<FhirLevel, string> = {
	1: "Least protection, most detail. Identifiers hashed, place and dates mostly kept.",
	2: "Balanced. Fewer identifiers, dates to the month, free text out.",
	3: "Most protection. Identifiers out, dates to the year, coded clinical data kept.",
};

/** Technique → the tier vocabulary the rest of the page colours chips by. */
const CHIP_KEY: Record<FhirTechnique, string> = {
	suppress: "suppress",
	hash: "hashing_with_salt",
	mask: "masking",
	free_text: "quasi_categorical",
	keep: "keep",
};

const TECHNIQUES: FhirTechnique[] = ["keep", "free_text", "mask", "hash", "suppress"];

const blockName = (no: number) => FHIR_BLOCKS.find((b) => b.no === no)?.name ?? `Block ${no}`;
const rowName = (id: string) => FHIR_SHEET_ROWS.find((r) => r.id === id)?.field ?? id;

interface Props {
	selection: FhirSelection;
	onChange: (next: FhirSelection) => void;
	/** Resource type → count in the uploaded bundle, when it could be read. */
	resourceCounts?: Record<string, number> | null;
	/** Released free text is NER-cleaned by skald-fta first (environments.ts). */
	nerFreeText?: boolean;
}

export default function FhirConfigPanel({ selection, onChange, resourceCounts, nerFreeText = false }: Props) {
	const isDark = useTheme().palette.mode === "dark";
	const [query, setQuery] = useState("");
	const [open, setOpen] = useState<Record<number, boolean>>({});
	const [onlyFlagged, setOnlyFlagged] = useState(false);

	const resolution = useMemo(() => resolveFhir(selection), [selection]);
	const modifiedCount = resolution.rows.filter((r) => r.modified).length;

	const q = query.trim().toLowerCase();
	const matches = (r: ResolvedFhirRow) =>
		!q ||
		[r.row.field, r.row.elements, blockName(r.row.block), ...r.row.nha, ...r.globs].some((s) =>
			s.toLowerCase().includes(q),
		);
	const flagged = (r: ResolvedFhirRow) =>
		r.modified || r.forcedBy.length > 0 || !!r.entry.note || r.effective === "not_applied" || r.effective === "fixed";
	const visible = resolution.rows.filter((r) => matches(r) && (!onlyFlagged || flagged(r)));

	const set = (patch: Partial<FhirSelection>) => onChange({ ...selection, ...patch });
	const setOverride = (r: ResolvedFhirRow, t: FhirTechnique) => {
		const overrides = { ...selection.overrides };
		if (t === r.levelTechnique) delete overrides[r.row.id];
		else overrides[r.row.id] = t;
		set({ overrides });
	};
	const setBlockLevel = (block: number, level: FhirLevel | "") => {
		const blockLevels = { ...selection.blockLevels };
		if (level === "") delete blockLevels[block];
		else blockLevels[block] = level;
		set({ blockLevels });
	};

	const chip = (t: FhirTechnique, size: "small" | "medium" = "small") => (
		<Chip size={size} label={TECHNIQUE_LABEL[t]} sx={{ ...tierChipSx(CHIP_KEY[t], isDark), height: 22 }} />
	);

	const effectiveCell = (r: ResolvedFhirRow) => {
		if (r.effective === "fixed")
			return (
				<Tooltip title={r.entry.fixed}>
					<Chip size="small" variant="outlined" label="Fixed" icon={<InfoOutlinedIcon />} sx={{ height: 22 }} />
				</Tooltip>
			);
		if (r.effective === "not_applied")
			return (
				<Tooltip title={r.entry.note ?? "No SKALD path for this field."}>
					<Chip size="small" color="warning" variant="outlined" label="Not applied" sx={{ height: 22 }} />
				</Tooltip>
			);
		const why = [
			r.chosen === "free_text" && selection.freeText === "suppress"
				? "Free text is suppressed: no NER runs on FHIR bundles yet."
				: null,
			r.forcedBy.length ? `Shares its SKALD path with: ${r.forcedBy.map(rowName).join(", ")}.` : null,
		].filter(Boolean);
		const differs = r.effective !== r.chosen;
		return (
			<Tooltip title={why.join(" ") || ""} disableHoverListener={!why.length}>
				<Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
					{chip(r.effective)}
					{differs && <InfoOutlinedIcon sx={{ fontSize: 16, opacity: 0.7 }} />}
				</Box>
			</Tooltip>
		);
	};

	const rowsOf = (block: number) => visible.filter((r) => r.row.block === block);

	return (
		<Box>
			{resourceCounts && Object.keys(resourceCounts).length > 0 && (
				<Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
					<Typography variant="subtitle2" sx={{ mb: 1 }}>
						FHIR Bundle detected: {Object.values(resourceCounts).reduce((a, b) => a + b, 0)} resources
					</Typography>
					<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
						{Object.entries(resourceCounts)
							.sort((a, b) => b[1] - a[1])
							.map(([rt, n]) => (
								<Chip key={rt} size="small" variant="outlined" label={`${rt} ${n}`} />
							))}
					</Box>
				</Paper>
			)}

			<Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
				<Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1 }}>
					Anonymisation level
				</Typography>
				<ToggleButtonGroup
					exclusive
					value={selection.level}
					onChange={(_, v: FhirLevel | null) => v && set({ level: v })}
					sx={{ display: "flex", flexWrap: "wrap", "& .MuiToggleButton-root": { flex: "1 1 160px", textTransform: "none" } }}
				>
					{([1, 2, 3] as FhirLevel[]).map((l) => (
						<ToggleButton key={l} value={l} sx={{ flexDirection: "column", alignItems: "flex-start", textAlign: "left", p: 1.5 }}>
							<Typography variant="body1" fontWeight={700}>
								Level {l}
							</Typography>
							<Typography variant="caption" sx={{ opacity: 0.8 }}>
								{LEVEL_TEXT[l]}
							</Typography>
						</ToggleButton>
					))}
				</ToggleButtonGroup>

				<FormControlLabel
					sx={{ mt: 1.5 }}
					control={
						<Switch
							checked={selection.freeText === "release"}
							onChange={(e) => set({ freeText: e.target.checked ? "release" : "suppress" })}
						/>
					}
					label={
						<Typography variant="body2">
							{nerFreeText
								? "Release free-text fields after NER cleaning (notes, conclusions, advice)"
								: "Release free-text fields as they are (notes, conclusions, advice)"}
						</Typography>
					}
				/>
				<Typography variant="caption" component="div" sx={{ opacity: 0.8, ml: 0.5 }}>
					{nerFreeText
						? "Off by default. Names, numbers and places in the \"Free text\" fields are removed by NER inside the secure environment before SKALD runs; the bundle's own names and identifiers are removed from the text as well. Fields set to Suppress stay out."
						: "Off by default. A \"Free text\" field is released exactly as it arrived: no NER runs on FHIR bundles yet. Leave this off unless the text was cleaned before upload. The propagation sweep still removes a released value that contains this patient's name or an identifier."}
				</Typography>
				<FormControlLabel
					sx={{ mt: 1 }}
					control={
						<Switch
							checked={selection.pseudonymNames}
							onChange={(e) => set({ pseudonymNames: e.target.checked })}
						/>
					}
					label={<Typography variant="body2">Name output files by pseudonym, not by the input file name</Typography>}
				/>
				<Typography variant="caption" component="div" sx={{ opacity: 0.8, ml: 0.5 }}>
					On by default. NHA bundle file names are case ids, which would otherwise appear in clear on the
					released files.
				</Typography>
			</Paper>

			<Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", mb: 1.5 }}>
				<TextField
					size="small"
					placeholder="Search a field, FHIR element or NHA name (e.g. telecom, birthDate, aadhaar)"
					value={query}
					onChange={(e) => setQuery(e.target.value)}
					sx={{ flex: "1 1 320px" }}
					InputProps={{
						startAdornment: (
							<InputAdornment position="start">
								<SearchIcon fontSize="small" />
							</InputAdornment>
						),
					}}
				/>
				<FormControlLabel
					control={<Switch size="small" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} />}
					label={<Typography variant="body2">Only changed or flagged</Typography>}
				/>
				<Button
					size="small"
					startIcon={<RestartAltIcon />}
					disabled={modifiedCount === 0 && Object.keys(selection.blockLevels).length === 0}
					onClick={() => set({ overrides: {}, blockLevels: {} })}
				>
					Reset {modifiedCount > 0 ? `${modifiedCount} change${modifiedCount === 1 ? "" : "s"}` : "changes"}
				</Button>
			</Box>

			{FHIR_BLOCKS.map((b) => {
				const rows = rowsOf(b.no);
				if (!rows.length) return null;
				const all = resolution.rows.filter((r) => r.row.block === b.no);
				const counts = TECHNIQUES.map((t) => [t, all.filter((r) => r.effective === t).length] as const).filter(
					([, n]) => n > 0,
				);
				const isOpen = q ? true : !!open[b.no];
				return (
					<Paper key={b.no} variant="outlined" sx={{ mb: 1.5, overflow: "hidden" }}>
						<Box
							sx={{ display: "flex", alignItems: "center", gap: 1, p: 1.25, cursor: "pointer", flexWrap: "wrap" }}
							onClick={() => setOpen((o) => ({ ...o, [b.no]: !isOpen }))}
						>
							{isOpen ? <ExpandMoreIcon /> : <ChevronRightIcon />}
							<Typography variant="subtitle2" sx={{ flex: "1 1 auto" }}>
								{b.no}. {b.name}{" "}
								<Typography component="span" variant="caption" sx={{ opacity: 0.7 }}>
									({all.length} fields)
								</Typography>
							</Typography>
							<Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap" }}>
								{counts.map(([t, n]) => (
									<Chip key={t} size="small" label={`${TECHNIQUE_LABEL[t]} ${n}`} sx={{ ...tierChipSx(CHIP_KEY[t], isDark), height: 22 }} />
								))}
							</Box>
							<Select
								size="small"
								value={selection.blockLevels[b.no] ?? ""}
								displayEmpty
								onClick={(e) => e.stopPropagation()}
								onChange={(e) => setBlockLevel(b.no, (e.target.value as FhirLevel | "") || "")}
								sx={{ minWidth: 150, fontSize: 13 }}
							>
								<MenuItem value="">Level {selection.level} (page)</MenuItem>
								{([1, 2, 3] as FhirLevel[]).map((l) => (
									<MenuItem key={l} value={l}>
										Level {l} for this block
									</MenuItem>
								))}
							</Select>
						</Box>
						{isOpen && (
							<Box sx={{ overflowX: "auto" }}>
								<Table size="small" sx={{ "& td, & th": { verticalAlign: "top" } }}>
									<TableHead>
										<TableRow>
											<TableCell sx={{ width: "24%" }}>Field</TableCell>
											<TableCell sx={{ width: "30%" }}>FHIR element(s)</TableCell>
											<TableCell>Level {all[0]?.level}</TableCell>
											<TableCell>Technique</TableCell>
											<TableCell>SKALD applies</TableCell>
										</TableRow>
									</TableHead>
									<TableBody>
										{rows.map((r) => (
											<TableRow key={r.row.id} sx={r.modified ? { background: isDark ? "rgba(59,130,246,0.08)" : "#eff6ff" } : undefined}>
												<TableCell>
													<Typography variant="body2" fontWeight={500}>
														{r.row.field}
													</Typography>
													{r.row.source === "new_rules" && (
														<Chip size="small" label="New rule" variant="outlined" sx={{ height: 18, fontSize: 11, mt: 0.5 }} />
													)}
													{/* A chip, not the text: several rows share one note
													    (the six Patient identifier rows), and printed in full it
													    buried the table. */}
													{r.entry.note && (
														<Tooltip title={r.entry.note}>
															<Chip
																size="small"
																color="warning"
																variant="outlined"
																icon={<InfoOutlinedIcon />}
																label="SKALD limit"
																sx={{ height: 20, fontSize: 11, mt: 0.5, ml: r.row.source === "new_rules" ? 0.5 : 0 }}
															/>
														</Tooltip>
													)}
												</TableCell>
												<TableCell>
													<Typography variant="caption" component="div">
														{r.row.elements}
													</Typography>
													{r.globs.length > 0 && (
														<Tooltip title={r.globs.join("\n")} componentsProps={{ tooltip: { sx: { whiteSpace: "pre-line" } } }}>
															<Typography variant="caption" component="div" sx={{ opacity: 0.6, fontFamily: "monospace", mt: 0.25 }}>
																{r.globs.length === 1 ? r.globs[0] : `${r.globs[0]} +${r.globs.length - 1}`}
															</Typography>
														</Tooltip>
													)}
												</TableCell>
												<TableCell>{chip(r.levelTechnique)}</TableCell>
												<TableCell>
													<Select
														size="small"
														value={r.chosen}
														disabled={r.effective === "fixed" || r.effective === "not_applied"}
														onChange={(e) => setOverride(r, e.target.value as FhirTechnique)}
														sx={{ minWidth: 120, fontSize: 13 }}
													>
														{TECHNIQUES.map((t) => (
															<MenuItem key={t} value={t}>
																{TECHNIQUE_LABEL[t]}
															</MenuItem>
														))}
													</Select>
												</TableCell>
												<TableCell>{effectiveCell(r)}</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							</Box>
						)}
					</Paper>
				);
			})}
			{visible.length === 0 && <Alert severity="info">No field matches "{query}".</Alert>}
		</Box>
	);
}

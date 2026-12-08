/**
 * Output preview for a FHIR Bundle run (SKALD fhir_bundle mode).
 *
 * Why it exists (2026-11-22): the generic preview reads a JSON output's first
 * array as rows. A Bundle's first array is `entry`, so each row was
 * {fullUrl, resource}, and the before/after table put the `resource` object
 * straight into a cell, which crashed the page (React error #31).
 *
 * A bundle is one patient's record, not a table. Kailash asked for:
 * - browsing by block (the same nine blocks as the configuration page);
 * - search by resource, field or value;
 * - the Before / After switch and flip of the CSV card, with colour PER FIELD
 *   rather than on the whole box: a field the anonymisation changed (hashed,
 *   masked, pseudonymised) is green on both sides, a field it removed is red
 *   on the original side, and a resource dropped whole is marked "dropped".
 *
 * The original is read from this browser's own copy and never uploaded. Which
 * original resource and field each anonymised one came from is worked out by
 * content in utils/fhirDiff.ts, since SKALD pseudonymises every id.
 */
import { useEffect, useMemo, useState } from "react";
import {
	Alert,
	Box,
	Chip,
	FormControlLabel,
	InputAdornment,
	Paper,
	Switch,
	Table,
	TableBody,
	TableCell,
	TableRow,
	TextField,
	Typography,
	useTheme,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { isFhirBundle } from "@/utils/fhirConfig";
import { FHIR_BLOCKS } from "@/utils/fhirLevels.generated";
import { diffBundles, plainResources, type DiffLeaf, type DiffResource } from "@/utils/fhirDiff";

/** Bundles above this are not parsed in the browser for preview. */
const PARSE_LIMIT = 20 * 1024 * 1024;
/** The raw JSON view shows at most this many characters. */
const SHOW_CHARS = 200_000;

/** Resource type → sheet block number. Types not listed go under "Other". */
const BLOCK_OF: Record<string, number> = {
	Patient: 1,
	...Object.fromEntries(
		[
			"Condition", "Observation", "Procedure", "DiagnosticReport", "MedicationStatement", "MedicationRequest",
			"MedicationAdministration", "MedicationDispense", "Medication", "Specimen", "Device", "AllergyIntolerance",
			"Immunization", "ImmunizationEvaluation", "ImmunizationRecommendation", "CarePlan", "ServiceRequest",
			"ImagingStudy", "ClinicalImpression", "AdverseEvent", "DetectedIssue", "RiskAssessment", "Goal",
			"NutritionOrder", "BodyStructure", "RequestGroup", "Substance", "MolecularSequence",
		].map((t) => [t, 2]),
	),
	...Object.fromEntries(["Practitioner", "PractitionerRole", "CareTeam", "VerificationResult"].map((t) => [t, 3])),
	...Object.fromEntries(
		["Organization", "Location", "HealthcareService", "Endpoint", "OrganizationAffiliation"].map((t) => [t, 4]),
	),
	RelatedPerson: 5,
	FamilyMemberHistory: 6,
	...Object.fromEntries(
		[
			"Claim", "ClaimResponse", "ExplanationOfBenefit", "Coverage", "CoverageEligibilityRequest",
			"CoverageEligibilityResponse", "Invoice", "ChargeItem", "ChargeItemDefinition", "Account",
			"PaymentReconciliation", "PaymentNotice", "EnrollmentRequest", "EnrollmentResponse", "InsurancePlan", "Contract",
		].map((t) => [t, 7]),
	),
	...Object.fromEntries(
		["Encounter", "EpisodeOfCare", "Appointment", "AppointmentResponse", "Schedule", "Slot"].map((t) => [t, 8]),
	),
	...Object.fromEntries(
		[
			"DocumentReference", "Composition", "Consent", "QuestionnaireResponse", "Media", "Provenance",
			"Communication", "CommunicationRequest", "Task", "List", "Library", "Group", "AuditEvent", "Binary",
		].map((t) => [t, 9]),
	),
};
const OTHER = 0;

async function readBundle(file: Blob | null | undefined): Promise<Record<string, unknown> | null> {
	if (!file || file.size > PARSE_LIMIT) return null;
	try {
		const doc = JSON.parse(await file.text());
		return isFhirBundle(doc) ? doc : null;
	} catch {
		return null;
	}
}

/** A short, human label for a resource in the list, read from its fields. */
function labelOf(r: DiffResource): string {
	const get = (p: string) => r.leaves.find((l) => l.path === p)?.value;
	return (
		get("code.text") ??
		get("code.coding[0].display") ??
		get("type.text") ??
		get("type[0].text") ??
		get("medicationCodeableConcept.text") ??
		get("vaccineCode.text") ??
		get("status") ??
		""
	);
}

function Highlight({ text, q }: { text: string; q: string }) {
	if (!q) return <>{text}</>;
	const i = text.toLowerCase().indexOf(q);
	if (i < 0) return <>{text}</>;
	return (
		<>
			{text.slice(0, i)}
			<Box component="mark" sx={{ bgcolor: "warning.light", color: "inherit", px: 0.25, borderRadius: 0.5 }}>
				{text.slice(i, i + q.length)}
			</Box>
			{text.slice(i + q.length)}
		</>
	);
}

export default function FhirOutputPreview({ output, input }: { output: Blob; input?: Blob | null }) {
	const isDark = useTheme().palette.mode === "dark";
	const [after, setAfter] = useState<Record<string, unknown> | null | undefined>(undefined);
	const [before, setBefore] = useState<Record<string, unknown> | null>(null);
	const [showRaw, setShowRaw] = useState(false);
	const [query, setQuery] = useState("");
	const [openBlocks, setOpenBlocks] = useState<Record<number, boolean>>({ 1: true });
	const [openItems, setOpenItems] = useState<Record<string, boolean>>({});
	// Before / After with the same toggle and flip as the CSV before/after card
	// (KAnonOutput BeforeAfterCard).
	const [tab, setTab] = useState<"before" | "after">("after");
	const [anim, setAnim] = useState({ key: 0, dir: "R" as "L" | "R" });
	const switchTab = (t: "before" | "after") => {
		if (t === tab) return;
		setAnim((a) => ({ key: a.key + 1, dir: t === "after" ? "R" : "L" }));
		setTab(t);
	};
	const showOriginal = tab === "before" && !!before;

	useEffect(() => {
		let cancelled = false;
		(async () => {
			const [a, b] = await Promise.all([readBundle(output), readBundle(input)]);
			if (!cancelled) {
				setAfter(a);
				setBefore(b);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [output, input]);

	const diff = useMemo(() => (after && before ? diffBundles(before, after) : null), [after, before]);
	const resources = useMemo<DiffResource[]>(
		() => (diff ? (showOriginal ? diff.before : diff.after) : after ? plainResources(after) : []),
		[diff, showOriginal, after],
	);
	const q = query.trim().toLowerCase();

	// With a query: a resource matches on its type or label (all fields shown),
	// or on fields (only the matching fields shown).
	const visible = useMemo(() => {
		return resources
			.map((r) => ({ r, label: labelOf(r) }))
			.map(({ r, label }) => {
				if (!q) return { r, label, leaves: r.leaves };
				if (r.type.toLowerCase().includes(q) || label.toLowerCase().includes(q)) return { r, label, leaves: r.leaves };
				const leaves = r.leaves.filter((l) => l.path.toLowerCase().includes(q) || l.value.toLowerCase().includes(q));
				return leaves.length ? { r, label, leaves } : null;
			})
			.filter((x): x is { r: DiffResource; label: string; leaves: DiffLeaf[] } => !!x);
	}, [resources, q]);

	if (after === undefined) return null;
	if (after === null) {
		return (
			<Alert severity="info" sx={{ mb: 2 }}>
				The anonymised FHIR Bundle is too large to preview here (or is not a single Bundle), but it downloads
				correctly.
			</Alert>
		);
	}

	const green = { bg: isDark ? "rgba(45,212,167,0.12)" : "#f0fdf4", fg: isDark ? "#86efac" : "#15803d" };
	const red = { bg: isDark ? "rgba(239,68,68,0.12)" : "#fff5f5", fg: isDark ? "#fca5a5" : "#991b1b" };
	const rowSx = (s: DiffLeaf["status"]) =>
		s === "changed" || s === "added"
			? { background: green.bg, color: green.fg, fontWeight: 600 }
			: s === "removed"
				? { background: red.bg, color: red.fg, textDecoration: "line-through", textDecorationColor: red.fg }
				: {};

	const blocks = [...FHIR_BLOCKS.map((b) => ({ no: b.no, name: b.name })), { no: OTHER, name: "Other resources" }];
	const blockOf = (type: string) => BLOCK_OF[type] ?? OTHER;
	const raw = () => {
		const text = JSON.stringify(showOriginal ? before : after, null, 2);
		return text.length > SHOW_CHARS ? `${text.slice(0, SHOW_CHARS)}\n… (truncated; download for the full bundle)` : text;
	};
	const chip = (label: string, c: { bg: string; fg: string }) => (
		<Chip size="small" label={label} sx={{ height: 20, fontSize: "0.68rem", fontWeight: 600, background: c.bg, color: c.fg }} />
	);

	return (
		<Box sx={{ mb: 3 }}>
			<Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1.5, flexWrap: "wrap", gap: 1 }}>
				<Typography variant="subtitle1" fontWeight={700}>
					Before vs After Anonymisation
				</Typography>
				{before && (
					<Box sx={{ display: "flex", border: isDark ? "1px solid rgba(45,212,167,0.25)" : "1px solid #e0e0e0", borderRadius: 1.5, overflow: "hidden" }}>
						{(["before", "after"] as const).map((t) => (
							<Box
								key={t}
								role="button"
								onClick={() => switchTab(t)}
								sx={{
									px: 2,
									py: 0.6,
									cursor: "pointer",
									fontSize: "0.8rem",
									fontWeight: tab === t ? 700 : 400,
									background: tab === t ? (t === "before" ? red.bg : green.bg) : "transparent",
									color: tab === t ? (t === "before" ? red.fg : green.fg) : "text.secondary",
									transition: "all 0.15s ease",
									userSelect: "none",
								}}
							>
								{t === "before" ? "Before" : "After"}
							</Box>
						))}
					</Box>
				)}
			</Box>

			<Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", mb: 1.5 }}>
				<TextField
					size="small"
					placeholder="Search a resource, field or value (e.g. Patient, birthDate, identifier, Hisar)"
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
					control={<Switch size="small" checked={showRaw} onChange={(e) => setShowRaw(e.target.checked)} />}
					label={<Typography variant="body2">Raw JSON</Typography>}
				/>
			</Box>

			<Box
				key={anim.key}
				sx={{
					"@keyframes flip-from-right": {
						"0%": { transform: "perspective(1400px) rotateY(32deg) translateZ(-40px)", opacity: 0 },
						"100%": { transform: "perspective(1400px) rotateY(0deg)  translateZ(0)", opacity: 1 },
					},
					"@keyframes flip-from-left": {
						"0%": { transform: "perspective(1400px) rotateY(-32deg) translateZ(-40px)", opacity: 0 },
						"100%": { transform: "perspective(1400px) rotateY(0deg)   translateZ(0)", opacity: 1 },
					},
					animation: `${anim.dir === "R" ? "flip-from-right" : "flip-from-left"} 0.42s cubic-bezier(0.34, 1.3, 0.64, 1)`,
					transformOrigin: "center center",
					willChange: "transform, opacity",
				}}
			>
				{showRaw ? (
					<Box
						component="pre"
						sx={{ m: 0, p: 1.5, maxHeight: 520, overflow: "auto", bgcolor: "action.hover", borderRadius: 1, fontFamily: "monospace", fontSize: "0.76rem" }}
					>
						{raw()}
					</Box>
				) : (
					<>
						{q && (
							<Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
								{visible.length
									? `${visible.length} resource${visible.length === 1 ? "" : "s"} match "${query.trim()}"`
									: `Nothing matches "${query.trim()}"`}
							</Typography>
						)}
						{blocks.map((b) => {
							const inBlock = visible.filter((v) => blockOf(v.r.type) === b.no);
							if (!inBlock.length) return null;
							const open = q ? true : !!openBlocks[b.no];
							const changed = inBlock.reduce((n, v) => n + v.r.changed, 0);
							const removed = inBlock.reduce((n, v) => n + v.r.removed, 0);
							return (
								<Paper key={b.no} variant="outlined" sx={{ mb: 1, overflow: "hidden" }}>
									<Box
										onClick={() => setOpenBlocks((o) => ({ ...o, [b.no]: !open }))}
										sx={{ display: "flex", alignItems: "center", gap: 1, p: 1, cursor: "pointer" }}
									>
										{open ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
										<Typography variant="subtitle2" sx={{ flex: 1 }}>
											{b.no ? `${b.no}. ` : ""}
											{b.name}
										</Typography>
										{diff && changed > 0 && chip(`${changed} changed`, green)}
										{diff && showOriginal && removed > 0 && chip(`${removed} removed`, red)}
										<Chip size="small" variant="outlined" label={inBlock.length} sx={{ height: 20 }} />
									</Box>
									{open &&
										inBlock.map(({ r, label, leaves }) => {
											const itemOpen = q ? true : !!openItems[r.key];
											return (
												<Box key={r.key} sx={{ borderTop: 1, borderColor: "divider" }}>
													<Box
														onClick={() => setOpenItems((o) => ({ ...o, [r.key]: !itemOpen }))}
														sx={{ display: "flex", alignItems: "center", gap: 1, px: 2, py: 0.75, cursor: "pointer" }}
													>
														{itemOpen ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
														<Typography variant="body2" fontWeight={600}>
															<Highlight text={r.type} q={q} />
														</Typography>
														{label && (
															<Typography variant="body2" color="text.secondary" noWrap sx={{ minWidth: 0, flex: 1 }}>
																<Highlight text={label} q={q} />
															</Typography>
														)}
														{diff && r.status === "dropped" && chip("dropped", red)}
														{diff && r.status !== "dropped" && r.changed > 0 && chip(`${r.changed} changed`, green)}
														{diff && showOriginal && r.status !== "dropped" && r.removed > 0 && chip(`${r.removed} removed`, red)}
													</Box>
													{itemOpen && (
														<Box sx={{ px: 2, pb: 1, overflowX: "auto" }}>
															<Table size="small">
																<TableBody>
																	{leaves.map((l) => (
																		<TableRow key={l.path}>
																			<TableCell sx={{ fontFamily: "monospace", fontSize: "0.74rem", width: "38%", color: "text.secondary", verticalAlign: "top", ...rowSx(l.status), fontWeight: 400 }}>
																				<Highlight text={l.path} q={q} />
																			</TableCell>
																			<TableCell sx={{ fontFamily: "monospace", fontSize: "0.74rem", wordBreak: "break-all", ...rowSx(l.status) }}>
																				<Highlight text={l.value} q={q} />
																			</TableCell>
																		</TableRow>
																	))}
																</TableBody>
															</Table>
														</Box>
													)}
												</Box>
											);
										})}
								</Paper>
							);
						})}
						{!q && !resources.length && <Alert severity="info">The bundle has no resources.</Alert>}
					</>
				)}
			</Box>
			<Typography variant="caption" color="text.secondary" sx={{ mt: 0.75, display: "block" }}>
				{!diff
					? "The anonymised bundle as released"
					: showOriginal
						? "Original bundle, read in this browser and never uploaded · Green = changed by anonymisation · Red = removed"
						: "The anonymised bundle as released · Green = changed by anonymisation (hashed, masked, pseudonymised)"}
			</Typography>
		</Box>
	);
}

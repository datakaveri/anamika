import {
	Box,
	Typography,
	Table,
	TableHead,
	TableBody,
	TableRow,
	TableCell,
	Alert,
	Tooltip,
	useTheme,
} from "@mui/material";
import StarIcon from "@mui/icons-material/Star";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { ParameterGridCell, Pass1Response } from "@/types/skaldPassTypes";

interface ParameterGridProps {
	pass1Result: Pass1Response;
	selectedCell: { k: number; suppression_limit: number } | null;
	onCellClick: (k: number, suppressionLimit: number) => void;
}

const K_VALUES = [5, 10, 50, 100];
const SUPPRESSION_LIMITS = [0.0, 0.01, 0.1];
const SUPPRESSION_LABELS = ["0%", "1%", "10%"];

const ParameterGrid = ({
	pass1Result,
	selectedCell,
	onCellClick,
}: ParameterGridProps) => {
	const isDark = useTheme().palette.mode === "dark";
	const { parameter_grid, k_optimal } = pass1Result;

	const getCell = (k: number, sl: number): ParameterGridCell | undefined =>
		parameter_grid.find(
			(c) => c.k === k && Math.abs(c.suppression_limit - sl) < 0.0001,
		);

	const feasibleCells = parameter_grid.filter((c) => c.feasible);
	const dmStarValues = feasibleCells.map((c) => c.dm_star);
	const minDm = Math.min(...dmStarValues);
	const maxDm = Math.max(...dmStarValues);

	const getCellBg = (cell: ParameterGridCell | undefined): string => {
		if (!cell || !cell.feasible) return isDark ? "rgba(255,255,255,0.04)" : "#f0f0f0";
		if (dmStarValues.length <= 1) return isDark ? "#2f4d86" : "#7f99e6";
		// Lower dm_star = darker page-blue (better). Higher = lighter page-blue.
		// Matches page gradient: #7f99e6 → #cfd7f3
		//
		// Dark mode runs the ramp the other way — from a deep blue up toward the
		// page blue — so "better" stays the more saturated end while the whole
		// grid sits below the panel it is on rather than glowing off it.
		const ratio =
			maxDm === minDm ? 0.5 : (cell.dm_star - minDm) / (maxDm - minDm);
		if (isDark) {
			const dr = Math.round(47 - ratio * 24);   // 47 → 23
			const dg = Math.round(77 - ratio * 38);   // 77 → 39
			const db = Math.round(134 - ratio * 60);  // 134 → 74
			return `rgb(${dr}, ${dg}, ${db})`;
		}
		const r = Math.round(127 + ratio * 80);  // 127 → 207
		const g = Math.round(153 + ratio * 62);  // 153 → 215
		const b = Math.round(230 + ratio * 13);  // 230 → 243
		return `rgb(${r}, ${g}, ${b})`;
	};

	const isSelected = (k: number, sl: number): boolean =>
		selectedCell?.k === k &&
		Math.abs((selectedCell?.suppression_limit ?? -1) - sl) < 0.0001;

	return (
		<Box sx={{ mt: 3 }}>
			<Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
				Pass 1 Results — Parameter Grid
			</Typography>

			<Alert severity="info" sx={{ mb: 2 }}>
				<strong>k&#8209;optimal = {k_optimal}</strong> — Largest k achievable
				at the configured suppression limit with zero suppression at the coarsest
				generalization level. Click a cell to adopt those parameters for Pass 2.
			</Alert>

			<Box sx={{ overflowX: "auto" }}>
				<Table
					size="small"
					sx={{ minWidth: 380, borderCollapse: "separate", borderSpacing: 2 }}
				>
					<TableHead>
						<TableRow>
							<TableCell sx={{ fontWeight: 700, border: "none" }}>
								k \ σ
							</TableCell>
							{SUPPRESSION_LIMITS.map((sl, i) => (
								<TableCell
									key={sl}
									align="center"
									sx={{ fontWeight: 700, border: "none" }}
								>
									{SUPPRESSION_LABELS[i]}
								</TableCell>
							))}
						</TableRow>
					</TableHead>
					<TableBody>
						{K_VALUES.map((k) => {
							const isOptimalRow = k === k_optimal;
							return (
								<TableRow key={k}>
									<TableCell
										sx={{
											fontWeight: 700,
											border: "none",
											borderLeft: isOptimalRow
												? "4px solid #f59e0b"
												: "4px solid transparent",
											color: isOptimalRow
												? isDark ? "#fbbf24" : "#b45309"
												: "inherit",
											pr: 1,
										}}
									>
										<Box
											sx={{
												display: "flex",
												alignItems: "center",
												gap: 0.5,
											}}
										>
											{isOptimalRow && (
												<StarIcon
													sx={{ fontSize: 14, color: "#f59e0b" }}
												/>
											)}
											k = {k}
										</Box>
									</TableCell>
									{SUPPRESSION_LIMITS.map((sl) => {
										const cell = getCell(k, sl);
										const selected = isSelected(k, sl);
										return (
											<Tooltip
												key={sl}
												title={
													cell?.feasible
														? `EQ classes: ${cell.num_equivalence_classes}`
														: "Infeasible"
												}
											>
												<TableCell
													align="center"
													onClick={() =>
														cell?.feasible && onCellClick(k, sl)
													}
													sx={{
														backgroundColor: selected ? "#16a34a" : getCellBg(cell),
														cursor: cell?.feasible
															? "pointer"
															: "default",
														border: "2px solid transparent",
														borderRadius: 1,
														color: selected
															? "#fff"
															: cell?.feasible
																? isDark ? "#dbeafe" : "#1a237e"
																: isDark ? "#4a5e72" : "#bdbdbd",
														transition: "background-color 0.15s",
														"&:hover": cell?.feasible && !selected ? { opacity: 0.82 } : {},
														minWidth: 110,
														py: 1,
													}}
												>
													{!cell || !cell.feasible ? (
														<Typography
															variant="caption"
															sx={{ color: isDark ? "#4a5e72" : "#bdbdbd" }}
														>
															—
														</Typography>
													) : (
														<Box>
															{/* Row 1: bin widths (bold) + selected checkmark */}
															<Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 0.5, mb: 0.15 }}>
																{selected && <CheckCircleIcon sx={{ fontSize: 12 }} />}
																{Array.isArray(cell.best_node) && cell.best_node.length > 0 && (
																	<Typography variant="caption" sx={{ fontWeight: 700, display: "block" }}>
																		Bin widths [{cell.best_node.join(", ")}]
																	</Typography>
																)}
															</Box>
															{/* Row 2: DM* */}
															<Typography variant="caption" sx={{ display: "block", opacity: 0.9 }}>
																DM* {cell.dm_star.toLocaleString()}
															</Typography>
															{/* Row 3: suppressed */}
															<Typography
																variant="caption"
																sx={{ display: "block", opacity: 0.85 }}
															>
																{cell.suppression_count} suppressed records
															</Typography>

														</Box>
													)}
												</TableCell>
											</Tooltip>
										);
									})}
								</TableRow>
							);
						})}
					</TableBody>
				</Table>
			</Box>

			<Typography
				variant="caption"
				sx={{ display: "block", mt: 1, color: "text.secondary" }}
			>
				Darker = lower dm* (better utility). Total records:{" "}
				{pass1Result.total_records.toLocaleString()}.
			</Typography>
		</Box>
	);
};

export default ParameterGrid;

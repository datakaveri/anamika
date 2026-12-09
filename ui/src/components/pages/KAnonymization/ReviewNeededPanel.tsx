import { useState } from "react";
import { useTheme } from "@mui/material/styles";
import {
	Box,
	Typography,
	Select,
	MenuItem,
	Button,
	Chip,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	Paper,
	Alert,
} from "@mui/material";
import RateReviewIcon from "@mui/icons-material/RateReview";
import CheckIcon from "@mui/icons-material/Check";

export type ReviewAction =
	| "suppress"
	| "encrypt"
	| "encrypt_fpe"
	| "hash"
	| "mask"
	| "tokenize"
	| "charcloak"
	| "quasi_categorical"
	| "quasi_numerical"
	| "ignore";

const ACTION_LABELS: Record<ReviewAction, string> = {
	suppress: "Suppress",
	encrypt: "Encrypt (standard)",
	encrypt_fpe: "Encrypt (format-preserving)",
	hash: "Hash",
	mask: "Mask",
	tokenize: "Tokenize",
	charcloak: "Charcloak",
	quasi_categorical: "Quasi-identifier (categorical)",
	quasi_numerical: "Quasi-identifier (numerical)",
	ignore: "Ignore",
};

interface ReviewNeededPanelProps {
	columns: string[];
	onApply: (assignments: Record<string, ReviewAction>) => void;
}

const ReviewNeededPanel = ({ columns, onApply }: ReviewNeededPanelProps) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const [assignments, setAssignments] = useState<Record<string, ReviewAction>>(
		() => Object.fromEntries(columns.map((col) => [col, "ignore"])),
	);
	const [applied, setApplied] = useState(false);

	const handleChange = (col: string, action: ReviewAction) => {
		setAssignments((prev) => ({ ...prev, [col]: action }));
		setApplied(false);
	};

	const handleApply = () => {
		onApply(assignments);
		setApplied(true);
	};

	const unresolved = Object.values(assignments).filter((a) => a === "ignore").length;

	return (
		<Paper
			variant="outlined"
			sx={{
				mt: 2,
				border: isDark ? "2px solid rgba(217,119,6,0.5)" : "2px solid #f59e0b",
				borderRadius: 2,
				overflow: "hidden",
			}}
		>
			<Box
				sx={{
					px: 2,
					py: 1.5,
					backgroundColor: isDark ? "rgba(217,119,6,0.1)" : "#fffbeb",
					borderBottom: isDark ? "1px solid rgba(217,119,6,0.25)" : "1px solid #fde68a",
					display: "flex",
					alignItems: "center",
					gap: 1,
				}}
			>
				<RateReviewIcon sx={{ color: "#d97706", fontSize: 20 }} />
				<Typography variant="subtitle2" sx={{ fontWeight: 700, color: isDark ? "#fde68a" : "#92400e" }}>
					Manual Review Required
				</Typography>
				<Chip
					label={`${columns.length} column${columns.length !== 1 ? "s" : ""}`}
					size="small"
					sx={{
						backgroundColor: isDark ? "rgba(217,119,6,0.15)" : "#fef3c7",
						color: isDark ? "#fde68a" : "#92400e",
						border: isDark ? "1px solid rgba(217,119,6,0.4)" : "1px solid #fcd34d",
						fontWeight: 600,
						fontSize: "0.7rem",
					}}
				/>
				<Typography variant="caption" sx={{ color: isDark ? "#fcd34d" : "#b45309", ml: 0.5 }}>
					— the classifier could not auto-assign these with enough confidence
				</Typography>
			</Box>

			<Box sx={{ px: 2, pt: 1.5, pb: 2 }}>
				<Table size="small">
					<TableHead>
						<TableRow>
							<TableCell sx={{ fontWeight: 700, color: isDark ? "#fde68a" : "#78350f", borderColor: isDark ? "rgba(217,119,6,0.25)" : "#fde68a" }}>
								Column
							</TableCell>
							<TableCell sx={{ fontWeight: 700, color: isDark ? "#fde68a" : "#78350f", borderColor: isDark ? "rgba(217,119,6,0.25)" : "#fde68a" }}>
								Privacy Action
							</TableCell>
						</TableRow>
					</TableHead>
					<TableBody>
						{columns.map((col) => (
							<TableRow
								key={col}
								sx={{
									backgroundColor: assignments[col] === "ignore" ? (isDark ? "rgba(217,119,6,0.05)" : "#fffbeb") : (isDark ? "rgba(45,212,167,0.06)" : "#f0fdf4"),
									"& td": { borderColor: isDark ? "rgba(217,119,6,0.15)" : "#fde68a" },
								}}
							>
								<TableCell>
									<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
										<Chip
											label="needs review"
											size="small"
											sx={{
												backgroundColor: isDark ? "rgba(217,119,6,0.15)" : "#fef3c7",
												color: isDark ? "#fde68a" : "#92400e",
												border: isDark ? "1px solid rgba(217,119,6,0.4)" : "1px solid #fcd34d",
												fontSize: "0.65rem",
												height: 18,
											}}
										/>
										<Typography variant="body2" sx={{ fontWeight: 600 }}>
											{col}
										</Typography>
									</Box>
								</TableCell>
								<TableCell>
									<Select
										size="small"
										value={assignments[col]}
										onChange={(e) => handleChange(col, e.target.value as ReviewAction)}
										sx={{
											minWidth: 240,
											"& .MuiOutlinedInput-notchedOutline": {
												borderColor: assignments[col] === "ignore" ? (isDark ? "rgba(217,119,6,0.4)" : "#fcd34d") : "#86efac",
											},
										}}
									>
										{(Object.keys(ACTION_LABELS) as ReviewAction[]).map((action) => (
											<MenuItem key={action} value={action}>
												{ACTION_LABELS[action]}
											</MenuItem>
										))}
									</Select>
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>

				<Box sx={{ mt: 2, display: "flex", alignItems: "center", gap: 2 }}>
					<Button
						variant="contained"
						size="small"
						startIcon={<CheckIcon />}
						onClick={handleApply}
						sx={{
							backgroundColor: "#d97706",
							"&:hover": { backgroundColor: "#b45309" },
							textTransform: "none",
							fontWeight: 600,
						}}
					>
						Apply Assignments
					</Button>
					{unresolved > 0 && !applied && (
						<Typography variant="caption" sx={{ color: isDark ? "#fcd34d" : "#b45309" }}>
							{unresolved} column{unresolved !== 1 ? "s" : ""} still set to Ignore
						</Typography>
					)}
					{applied && (
						<Typography variant="caption" sx={{ color: isDark ? "#86efac" : "#15803d", fontWeight: 600 }}>
							✓ Applied to configuration
						</Typography>
					)}
				</Box>

				{applied && (
					<Alert severity="success" sx={{ mt: 1.5, py: 0.5 }}>
						Assignments merged into the pipeline config. Review the sections below to confirm.
					</Alert>
				)}
			</Box>
		</Paper>
	);
};

export default ReviewNeededPanel;

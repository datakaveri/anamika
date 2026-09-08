import { Fragment, useMemo, useState } from "react";
import {
	Alert,
	Box,
	Button,
	Chip,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	IconButton,
	Link,
	Paper,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	TextField,
	Tooltip,
	Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import {
	BENCHMARK_EPSILONS,
	BENCHMARK_METHODS,
	METHOD_LABELS,
	OUR_METHOD,
	PUBLISHED_WCSS,
	applyOverrides,
	bestMethodAt,
	cellKey,
	clearOverrides,
	loadOverrides,
	nonPrivateKey,
	saveOverrides,
	type BenchmarkDimension,
	type BenchmarkOverrides,
	type BenchmarkRow,
} from "./kmeansBenchmark";

/**
 * Published WCSS comparison of RUGNIK against the other DP k-means
 * implementations.
 *
 * This is a claim about benchmark data in a paper, not about the user's run —
 * nothing from the enclave reaches it. The distinction is worth keeping visible
 * on screen, which is why the dialog says so rather than sitting the table next
 * to the run's own numbers where the two could be confused.
 *
 * Every cell is editable, because these are transcribed figures with a
 * submission still in review: a number can change, and correcting it in the
 * browser beats shipping a rebuild mid-demo. Edits persist per browser and
 * "Reset" returns to what the paper published.
 */

/** Three decimals, matching the paper's own precision. */
const format = (value: number): string =>
	Number.isFinite(value) ? value.toFixed(3) : "—";

interface EditableCellProps {
	value: number;
	edited: boolean;
	emphasise: boolean;
	onCommit: (value: number | null) => void;
}

/**
 * Click to edit, Enter or blur to commit, Escape to abandon.
 *
 * Click-to-edit rather than 216 permanently-mounted inputs: the table is large
 * enough that rendering an input per cell is felt, and a grid of boxes reads as
 * a form rather than as a result.
 */
const EditableCell = ({ value, edited, emphasise, onCommit }: EditableCellProps) => {
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState("");

	const start = () => {
		setDraft(String(value));
		setEditing(true);
	};

	const commit = () => {
		setEditing(false);
		const trimmed = draft.trim();
		// Emptying a cell is how you clear an override rather than how you set
		// the value to nothing.
		if (trimmed === "") {
			onCommit(null);
			return;
		}
		const parsed = Number(trimmed);
		if (Number.isFinite(parsed)) onCommit(parsed);
	};

	if (editing) {
		return (
			<TableCell align="right" sx={{ p: 0.5 }}>
				<TextField
					autoFocus
					size="small"
					variant="outlined"
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onBlur={commit}
					onKeyDown={(event) => {
						if (event.key === "Enter") commit();
						if (event.key === "Escape") setEditing(false);
					}}
					inputProps={{
						inputMode: "decimal",
						style: { textAlign: "right", padding: "4px 6px", fontSize: "0.78rem" },
					}}
					sx={{ width: 82 }}
				/>
			</TableCell>
		);
	}

	return (
		<TableCell
			align="right"
			onClick={start}
			title={edited ? "Edited — clear the box to restore the published value" : "Click to edit"}
			sx={{
				cursor: "pointer",
				fontSize: "0.78rem",
				fontWeight: emphasise ? 700 : 400,
				whiteSpace: "nowrap",
				textDecoration: edited ? "underline dotted" : "none",
				"&:hover": { backgroundColor: "action.hover" },
			}}
		>
			{format(value)}
		</TableCell>
	);
};

interface KmeansBenchmarkDialogProps {
	open: boolean;
	onClose: () => void;
}

const KmeansBenchmarkDialog = ({ open, onClose }: KmeansBenchmarkDialogProps) => {
	const [dimension, setDimension] = useState<BenchmarkDimension>(2);
	const [overrides, setOverrides] = useState<BenchmarkOverrides>(() => loadOverrides());

	const rows = useMemo(() => applyOverrides(PUBLISHED_WCSS, overrides), [overrides]);
	const visibleRows = useMemo(
		() => rows.filter((row) => row.d === dimension),
		[rows, dimension]
	);

	const setOverride = (key: string, value: number | null) => {
		setOverrides((previous) => {
			const next = { ...previous };
			if (value === null) delete next[key];
			else next[key] = value;
			saveOverrides(next);
			return next;
		});
	};

	const resetAll = () => {
		clearOverrides();
		setOverrides({});
	};

	const editedCount = Object.keys(overrides).length;

	return (
		<Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth scroll="paper">
			<DialogTitle sx={{ pr: 6 }}>
				How RUGNIK compares
				<Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
					Published benchmark results for the grid-selection rule behind this run
				</Typography>
				<IconButton
					onClick={onClose}
					sx={{ position: "absolute", right: 8, top: 8 }}
					aria-label="Close"
				>
					<CloseIcon />
				</IconButton>
			</DialogTitle>

			<DialogContent dividers>
				<Alert severity="info" sx={{ mb: 2 }}>
					These are figures from the paper's own synthetic benchmarks. They describe how
					the algorithm performs in general — nothing here is measured from your dataset
					or your run.
				</Alert>

				<Box
					sx={{
						display: "grid",
						gridTemplateColumns: "repeat(3, 1fr)",
						gap: 2,
						mb: 2.5,
						"@media (max-width: 800px)": { gridTemplateColumns: "1fr" },
					}}
				>
					<Paper variant="outlined" sx={{ p: 1.5 }}>
						<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
							Data
						</Typography>
						<Typography variant="body2" color="text.secondary">
							Synthetic datasets generated as in Su et al., the paper that introduced
							EUGkM, so no method is being tested on its author's home ground alone.
							Swept across dimensions <strong>d = 2 and 3</strong>, cluster counts{" "}
							<strong>K = 2, 4, 8</strong>, and dataset sizes{" "}
							<strong>N = 100 to 1600</strong>, scaled with K.
						</Typography>
					</Paper>
					<Paper variant="outlined" sx={{ p: 1.5 }}>
						<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
							Setup
						</Typography>
						<Typography variant="body2" color="text.secondary">
							Four differentially private k-means implementations run at matched
							privacy budgets, ε from 0.1 to 1.0 — RUGNIK, EUGkM, DPLloyd from IBM's
							diffprivlib, and Google's coreset-based clustering. Non-private k-means
							on the same data is included as a floor: no private method can beat it.
						</Typography>
					</Paper>
					<Paper variant="outlined" sx={{ p: 1.5 }}>
						<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
							Metric
						</Typography>
						<Typography variant="body2" color="text.secondary">
							Average <strong>within-cluster sum of squares</strong> — for each
							cluster, the summed squared distance from its points to its centroid,
							averaged over clusters. It measures how tightly the clusters fit the
							data, so <strong>lower is better</strong>. Figures are averages over
							repeated runs.
						</Typography>
					</Paper>
				</Box>

				<Box
					sx={{
						display: "flex",
						alignItems: "center",
						gap: 1,
						mb: 1.5,
						flexWrap: "wrap",
					}}
				>
					<Typography variant="body2" sx={{ mr: 0.5 }}>
						Dimensions:
					</Typography>
					{([2, 3] as BenchmarkDimension[]).map((d) => (
						<Chip
							key={d}
							label={`d = ${d}`}
							size="small"
							onClick={() => setDimension(d)}
							color={dimension === d ? "primary" : "default"}
							variant={dimension === d ? "filled" : "outlined"}
						/>
					))}
					<Box sx={{ flexGrow: 1 }} />
					<Typography variant="caption" color="text.secondary">
						Lowest WCSS in each column is shown in bold. Click any figure to edit it.
					</Typography>
				</Box>

				<Box sx={{ overflowX: "auto" }}>
					<Table size="small" sx={{ minWidth: 720 }}>
						<TableHead>
							<TableRow>
								<TableCell sx={{ fontWeight: 700 }}>Method</TableCell>
								{BENCHMARK_EPSILONS.map((epsilon) => (
									<TableCell key={epsilon} align="right" sx={{ fontWeight: 700, whiteSpace: "nowrap" }}>
										ε = {epsilon}
									</TableCell>
								))}
							</TableRow>
						</TableHead>
						<TableBody>
							{visibleRows.map((row: BenchmarkRow) => (
								<Fragment key={`${row.K}-${row.N}-${row.d}`}>
									<TableRow>
										<TableCell
											colSpan={BENCHMARK_EPSILONS.length + 1}
											sx={{
												backgroundColor: "action.hover",
												fontWeight: 700,
												fontSize: "0.78rem",
											}}
										>
											K = {row.K} · N = {row.N}
										</TableCell>
									</TableRow>

									{BENCHMARK_METHODS.map((method) => {
										const isOurs = method === OUR_METHOD;
										return (
											<TableRow
												key={method}
												sx={
													isOurs
														? { backgroundColor: "rgba(79,70,229,0.06)" }
														: undefined
												}
											>
												<TableCell
													sx={{
														fontSize: "0.78rem",
														fontWeight: isOurs ? 700 : 400,
														whiteSpace: "nowrap",
													}}
												>
													{METHOD_LABELS[method]}
												</TableCell>
												{BENCHMARK_EPSILONS.map((epsilon, index) => {
													const key = cellKey(row, method, index);
													return (
														<EditableCell
															key={`${key}-${epsilon}`}
															value={row.wcss[method][index]}
															edited={overrides[key] !== undefined}
															emphasise={bestMethodAt(row, index) === method}
															onCommit={(value) => setOverride(key, value)}
														/>
													);
												})}
											</TableRow>
										);
									})}

									<TableRow>
										<TableCell
											sx={{
												fontSize: "0.78rem",
												fontStyle: "italic",
												color: "text.secondary",
												whiteSpace: "nowrap",
											}}
										>
											No privacy (floor)
										</TableCell>
										<TableCell
											colSpan={BENCHMARK_EPSILONS.length}
											align="center"
											sx={{ fontSize: "0.78rem", color: "text.secondary" }}
										>
											<Tooltip title="Independent of ε — the same non-private clustering for every budget">
												<Box component="span">
													<EditableCellInline
														value={row.nonPrivate}
														edited={overrides[nonPrivateKey(row)] !== undefined}
														onCommit={(value) =>
															setOverride(nonPrivateKey(row), value)
														}
													/>
												</Box>
											</Tooltip>
										</TableCell>
									</TableRow>
								</Fragment>
							))}
						</TableBody>
					</Table>
				</Box>

				<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 2 }}>
					RUGNIK has the lowest WCSS in 100 of the 108 columns here, and beats both IBM's
					diffprivlib and Google's coreset clustering in all 108. Against EUGkM its
					advantage is largest exactly where grid choice matters most: at ε = 0.1 it is
					1.1× to 4.8× lower in every configuration. The eight columns EUGkM leads are
					almost all at ε = 1.0, the loosest budget, and by under 3%. Source:{" "}
					<Link
						href="https://arxiv.org/pdf/2603.26963"
						target="_blank"
						rel="noopener noreferrer"
					>
						On the Optimal Number of Grids for Differentially Private Non-Interactive
						K-Means Clustering
					</Link>
					, submitted to SPCOM 2026.
				</Typography>
			</DialogContent>

			<DialogActions sx={{ px: 3, py: 2 }}>
				{editedCount > 0 && (
					<Typography variant="caption" color="text.secondary" sx={{ mr: "auto" }}>
						{editedCount} {editedCount === 1 ? "figure" : "figures"} edited in this
						browser
					</Typography>
				)}
				<Button
					startIcon={<RestartAltIcon />}
					onClick={resetAll}
					disabled={editedCount === 0}
				>
					Reset to published values
				</Button>
				<Button variant="contained" onClick={onClose}>
					Close
				</Button>
			</DialogActions>
		</Dialog>
	);
};

/** The non-private figure sits in a merged cell, so it edits without a TableCell. */
const EditableCellInline = ({
	value,
	edited,
	onCommit,
}: {
	value: number;
	edited: boolean;
	onCommit: (value: number | null) => void;
}) => {
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState("");

	if (editing) {
		const commit = () => {
			setEditing(false);
			const trimmed = draft.trim();
			if (trimmed === "") {
				onCommit(null);
				return;
			}
			const parsed = Number(trimmed);
			if (Number.isFinite(parsed)) onCommit(parsed);
		};
		return (
			<TextField
				autoFocus
				size="small"
				value={draft}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === "Enter") commit();
					if (event.key === "Escape") setEditing(false);
				}}
				inputProps={{
					inputMode: "decimal",
					style: { textAlign: "center", padding: "4px 6px", fontSize: "0.78rem" },
				}}
				sx={{ width: 96 }}
			/>
		);
	}

	return (
		<Box
			component="span"
			onClick={() => {
				setDraft(String(value));
				setEditing(true);
			}}
			sx={{
				cursor: "pointer",
				textDecoration: edited ? "underline dotted" : "none",
				"&:hover": { textDecoration: "underline" },
			}}
		>
			{format(value)}
		</Box>
	);
};

export default KmeansBenchmarkDialog;

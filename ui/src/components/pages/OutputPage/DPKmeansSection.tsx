import {
	Accordion,
	AccordionDetails,
	AccordionSummary,
	Alert,
	Box,
	Paper,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import DPKmeansScatter from "@/components/ReusableComponents/Echarts/DPKmeansScatter";
import DPKmeansPlotImage from "./DPKmeansPlotImage";

/**
 * Result view for a differentially private k-means query.
 *
 * Reading order is deliberate: warnings first, because a sparse-grid warning
 * means the centroids below it are mostly noise and the user needs to know that
 * before they read them, not after. Then the table (the answer), then the
 * charts, then the run parameters.
 *
 * Cluster weights are shown as approximate throughout. They are noisy counts and
 * will not sum to rows_used, so presenting them as exact — or totalling them —
 * would claim a precision the query does not have.
 */

export interface KmeansGrid {
	m?: number;
	cells?: number;
	method?: string;
	n_public?: number;
}

export interface KmeansResultPayload {
	attributes?: string[];
	centroids?: number[][];
	cluster_weights?: number[];
	cluster_cell_counts?: number[];
	epsilon?: number;
	sensitivity?: number;
	noise_scale?: number;
	K?: number;
	grid?: KmeansGrid;
	rows_used?: number;
	rows_dropped?: number;
	iterations?: number;
	converged?: boolean;
	wcss_noisy?: number;
	wcss_by_iteration?: number[];
	n_init?: number;
	max_iter?: number;
	negative_weight_policy?: string;
	warnings?: string[];
	/** item_level_kmeans_convergence.png — how the algorithm settled, iteration by iteration. */
	plot_convergence?: string;
	/** item_level_kmeans_wcss.png — within-cluster sum of squares across iterations. */
	plot_wcss?: string;
	[k: string]: unknown;
}

/** Matches the spec's table: whole numbers above 1000, one decimal below. */
const formatCoordinate = (value: unknown): string => {
	const parsed = Number(value);
	if (!Number.isFinite(parsed)) return "-";
	return parsed.toLocaleString(undefined, {
		maximumFractionDigits: Math.abs(parsed) >= 1000 ? 0 : 1,
	});
};

const formatCount = (value: unknown): string => {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? Math.round(parsed).toLocaleString() : "-";
};

const formatNumber = (value: unknown, digits = 2): string => {
	const parsed = Number(value);
	return Number.isFinite(parsed)
		? parsed.toLocaleString(undefined, { maximumFractionDigits: digits })
		: "-";
};

/**
 * "47 × 47 = 2,209 bins (auto, rugnik)" — the resolution the result was computed
 * at.
 *
 * A method name in the response means the engine chose the resolution itself by
 * that procedure, which is what `grid_method` selects between; `m` in the config
 * overrides it. So a named method is reported as automatic, and the name is kept
 * because it says which of the two procedures ran.
 */
const describeGrid = (grid: KmeansGrid | undefined): string => {
	if (!grid || !Number.isFinite(Number(grid.m))) return "-";
	const m = Number(grid.m);
	const cells = Number.isFinite(Number(grid.cells)) ? Number(grid.cells) : m * m;
	const bins = `${m} × ${m} = ${cells.toLocaleString()} bins`;
	return grid.method ? `${bins} (auto, ${grid.method})` : bins;
};

const DetailRow = ({ label, value }: { label: string; value: string }) => (
	<TableRow>
		<TableCell sx={{ fontWeight: 700, width: "38%" }}>{label}</TableCell>
		<TableCell>{value}</TableCell>
	</TableRow>
);

const DPKmeansSection = ({ result }: { result: KmeansResultPayload }) => {
	const attributes = Array.isArray(result?.attributes) ? result.attributes : [];
	const centroids = Array.isArray(result?.centroids) ? result.centroids : [];
	const weights = Array.isArray(result?.cluster_weights) ? result.cluster_weights : [];
	const cellCounts = Array.isArray(result?.cluster_cell_counts)
		? result.cluster_cell_counts
		: [];
	const warnings = Array.isArray(result?.warnings) ? result.warnings : [];
	const rowsDropped = Number(result?.rows_dropped ?? 0);
	const hasClusterChart = centroids.length > 0 && attributes.length === 2;

	return (
		<Box sx={{ p: 3 }}>
			{warnings.map((warning, index) => (
				<Alert key={index} severity="warning" sx={{ mb: 2 }}>
					{warning}
				</Alert>
			))}

			<Paper sx={{ p: 2, mb: 3 }}>
				<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
					Cluster profiles
				</Typography>
				<Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
					One representative point per cluster. Record counts are approximate — they
					carry the noise that makes the result private, and will not sum exactly to the
					number of rows read.
				</Typography>
				<Table size="small">
					<TableHead>
						<TableRow>
							<TableCell sx={{ fontWeight: 700 }}>Cluster</TableCell>
							{attributes.map((attribute) => (
								<TableCell key={attribute} sx={{ fontWeight: 700 }} align="right">
									{attribute}
								</TableCell>
							))}
							<TableCell sx={{ fontWeight: 700 }} align="right">
								Approx. records
							</TableCell>
						</TableRow>
					</TableHead>
					<TableBody>
						{centroids.map((centroid, index) => (
							<TableRow key={index}>
								<TableCell>{index}</TableCell>
								{attributes.map((attribute, axis) => (
									<TableCell key={attribute} align="right">
										{formatCoordinate(centroid?.[axis])}
									</TableCell>
								))}
								<TableCell align="right">{formatCount(weights[index])}</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
				{centroids.length === 0 && (
					<Typography variant="body2" color="text.secondary">
						This run returned no centroids.
					</Typography>
				)}
			</Paper>

			{hasClusterChart && (
				<Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
					<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
						Cluster positions
					</Typography>
					<DPKmeansScatter
						attributes={attributes}
						centroids={centroids}
						clusterWeights={weights}
						title=""
					/>
					<Typography variant="caption" color="text.secondary">
						Marker area is proportional to the approximate number of records in the
						cluster. Drawn from the table above — nothing is fetched for this chart.
					</Typography>
				</Paper>
			)}

			{/*
			 * The two diagnostic plots the engine writes to blob storage, encrypted
			 * the same way the main result is — see DPKmeansPlotImage. Both describe
			 * how the run behaved rather than what it found, which is why they sit
			 * apart from the cluster chart above: that one is the answer, these are
			 * "should you trust the answer".
			 */}
			<Box
				sx={{
					display: "grid",
					gridTemplateColumns: "1fr 1fr",
					gap: 2,
					mb: 3,
					"@media (max-width: 900px)": { gridTemplateColumns: "1fr" },
				}}
			>
				<Paper variant="outlined" sx={{ p: 2 }}>
					<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
						Convergence
					</Typography>
					<Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
						How the algorithm's cluster assignments settled, iteration by iteration.
					</Typography>
					<DPKmeansPlotImage path={result?.plot_convergence} title="Convergence" />
				</Paper>

				<Paper variant="outlined" sx={{ p: 2 }}>
					<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
						WCSS
					</Typography>
					<Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
						Within-cluster sum of squares across iterations — lower and flatter means the
						clusters settled into a tighter fit.
					</Typography>
					<DPKmeansPlotImage path={result?.plot_wcss} title="WCSS" />
				</Paper>
			</Box>

			<Accordion sx={{ mt: 1 }} defaultExpanded={false}>
				<AccordionSummary expandIcon={<ExpandMoreIcon />}>
					<Typography fontWeight={700}>Run details</Typography>
				</AccordionSummary>
				<AccordionDetails>
					<Table size="small">
						<TableBody>
							<DetailRow label="Privacy budget" value={formatNumber(result?.epsilon, 4)} />
							<DetailRow label="Sensitivity" value={formatNumber(result?.sensitivity, 4)} />
							<DetailRow
								label="Noise added per bin"
								value={formatNumber(result?.noise_scale, 4)}
							/>
							<DetailRow
								label="Grid resolution"
								value={describeGrid(result?.grid)}
							/>
							<DetailRow
								label="Approximate dataset size"
								value={formatCount(result?.grid?.n_public)}
							/>
							<DetailRow label="Clusters (K)" value={formatCount(result?.K)} />
							<DetailRow label="Rows read" value={formatCount(result?.rows_used)} />
							{rowsDropped > 0 && (
								<DetailRow
									label="Rows skipped"
									value={`${formatCount(rowsDropped)} rows skipped (missing or non-numeric values)`}
								/>
							)}
							<DetailRow label="Iterations" value={formatCount(result?.iterations)} />
							<DetailRow
								label="Converged"
								value={
									result?.converged === undefined
										? "-"
										: result.converged
											? "Yes"
											: "No — stopped at the iteration limit"
								}
							/>
							{cellCounts.length > 0 && (
								<DetailRow
									label="Bins per cluster"
									value={cellCounts.map((count) => formatCount(count)).join(", ")}
								/>
							)}
							{result?.wcss_noisy !== undefined && (
								<DetailRow
									label="Within-cluster spread (noisy)"
									value={formatNumber(result.wcss_noisy)}
								/>
							)}
							{result?.n_init !== undefined && (
								<DetailRow label="Restarts" value={formatCount(result.n_init)} />
							)}
							{result?.max_iter !== undefined && (
								<DetailRow label="Maximum iterations" value={formatCount(result.max_iter)} />
							)}
							{result?.negative_weight_policy !== undefined && (
								<DetailRow
									label="Negative weight policy"
									value={String(result.negative_weight_policy)}
								/>
							)}
						</TableBody>
					</Table>
				</AccordionDetails>
			</Accordion>
		</Box>
	);
};

export default DPKmeansSection;

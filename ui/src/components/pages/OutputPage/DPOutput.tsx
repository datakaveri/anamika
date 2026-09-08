import { useEffect, useMemo, useState } from "react";
import { useSelector, useDispatch } from "react-redux";
import { RootState, AppDispatch } from "@/store/store";
import { getOutput } from "@/store/output/outputSlice";
import { setEpsilonValue } from "@/store/epsilonSlider/epsilonSliderSlice";
import BarChart from "@/components/ReusableComponents/Echarts/BarChart";
import DPLaplaceMeanGraph from "@/components/ReusableComponents/Echarts/DPLaplaceMeanGraph";
import EpsilonSlider from "@/components/ReusableComponents/EpsilonSlider/threeDecimalEps";
import {
	Accordion,
	AccordionDetails,
	AccordionSummary,
	Alert,
	Box,
	Paper,
	Tab,
	Table,
	TableBody,
	TableCell,
	TableRow,
	Tabs,
	Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { computeLiveNoisy } from "@/utils/laplacePdf";
import DPKmeansSection, { type KmeansResultPayload } from "./DPKmeansSection";
import { KMEANS_QUERY } from "@/utils/dpKmeans";

const DEFAULT_EPSILON = 0.1;

type EpsilonPrecomputedValue = {
	epsilon: number;
	noise?: number | number[];
	dp_mean?: number;
	dp_count?: number;
	dp_count_raw?: number;
	noisy_histogram?: number[];
};

type EpsilonSliderPrecomputed = {
	metric?: "mean" | "count" | "histogram";
	base_epsilon?: number;
	sensitivity?: number;
	true_mean?: number;
	base_dp_mean?: number;
	true_count?: number;
	base_dp_count?: number;
	true_histogram?: number[];
	base_noisy_histogram?: number[];
	values?: EpsilonPrecomputedValue[];
};

type QueryResultPayload = {
	query?: string;
	attribute?: string;
	bin_labels?: string[];
	histogram?: number[];
	true_histogram?: number[];
	true_mean?: number;
	dp_mean?: number;
	true_count?: number;
	dp_count?: number;
	sensitivity?: number;
	epsilon?: number;
	epsilon_slider_precomputed?: EpsilonSliderPrecomputed;
	[k: string]: unknown;
};

type OutputQueryItem = {
	key: string;
	title: string;
	query: string;
	result: QueryResultPayload;
};

/** Tab labels for a single-query result, which reports only the raw name. */
const QUERY_TITLES: Record<string, string> = {
	mean: "Mean",
	count: "Count",
	histogram: "Histogram",
	kmeans: "K-Means",
};

const formatMetricValue = (value: number) =>
	Number.isInteger(value) ? value.toString() : value.toFixed(4);

const getClosestPrecomputed = (
	values: EpsilonPrecomputedValue[] | undefined,
	epsilon: number,
): EpsilonPrecomputedValue | undefined => {
	if (!values?.length) return undefined;
	let closest = values[0];
	let minDistance = Math.abs(values[0].epsilon - epsilon);

	for (let i = 1; i < values.length; i++) {
		const distance = Math.abs(values[i].epsilon - epsilon);
		if (distance < minDistance) {
			minDistance = distance;
			closest = values[i];
		}
	}
	return closest;
};

const QueryEpsilonInfo = ({
	baseEpsilon,
	selectedEpsilon,
}: {
	baseEpsilon: number;
	selectedEpsilon: number;
}) => (
	<Box sx={{ display: "flex", flexWrap: "wrap", gap: 2, mb: 2 }}>
		<Typography variant="body2">
			<strong>Query Epsilon:</strong> {baseEpsilon.toFixed(3)}
		</Typography>
		<Typography variant="body2">
			<strong>Selected Epsilon:</strong> {selectedEpsilon.toFixed(3)}
		</Typography>
	</Box>
);

const DPLaplaceSection = ({
	result,
	metricLabel,
	trueLabel,
	dpLabel,
}: {
	result: QueryResultPayload;
	metricLabel: "Mean" | "Count";
	trueLabel: string;
	dpLabel: string;
}) => {
	const dispatch = useDispatch<AppDispatch>();
	const epsilon = useSelector((state: RootState) => state.epsilonSlider.value);
	const precomputed = result.epsilon_slider_precomputed;
	const epsilon0 = precomputed?.base_epsilon ?? result.epsilon ?? DEFAULT_EPSILON;
	const sensitivity = precomputed?.sensitivity ?? result.sensitivity ?? 0;
	const selectedPrecomputed = getClosestPrecomputed(precomputed?.values, epsilon);

	const trueValue =
		metricLabel === "Count"
			? precomputed?.true_count ?? result.true_count ?? 0
			: precomputed?.true_mean ?? result.true_mean ?? 0;

	const dpValueRaw =
		metricLabel === "Count"
			? precomputed?.base_dp_count ?? result.dp_count ?? 0
			: precomputed?.base_dp_mean ?? result.dp_mean ?? 0;
	const dpValue = metricLabel === "Count" ? Math.round(dpValueRaw) : dpValueRaw;

	useEffect(() => {
		dispatch(setEpsilonValue(epsilon0));
	}, [dispatch, epsilon0]);

	const b = Math.max(1e-12, sensitivity / Math.max(1e-6, epsilon));

	const isBaseEpsilonSelected = Math.abs(epsilon - epsilon0) < 1e-9;
	const precomputedValueForEpsilon =
		metricLabel === "Count"
			? selectedPrecomputed?.dp_count
			: selectedPrecomputed?.dp_mean;
	const fallbackComputed = computeLiveNoisy(
		trueValue,
		dpValueRaw,
		sensitivity,
		epsilon0,
		epsilon,
	);
	const liveNoisyRaw = isBaseEpsilonSelected
		? dpValueRaw
		: precomputedValueForEpsilon ?? fallbackComputed;
	const liveNoisy =
		metricLabel === "Count" ? Math.round(liveNoisyRaw) : liveNoisyRaw;

	const liveLabel = metricLabel === "Count" ? "Selected DP Count" : "Live Noisy Mean";

	return (
		<Box sx={{ p: 3 }}>
			<Paper sx={{ p: 2, mb: 3 }}>
				<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
					Values
				</Typography>
				<QueryEpsilonInfo baseEpsilon={epsilon0} selectedEpsilon={epsilon} />
				<Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
					<Typography variant="body2">
						<strong>{trueLabel}:</strong> {formatMetricValue(trueValue)}
					</Typography>
					<Typography variant="body2">
						<strong>{dpLabel}:</strong> {formatMetricValue(dpValue)}
					</Typography>
					<Typography variant="body2">
						<strong>b:</strong> {b.toFixed(4)}
					</Typography>
					<Typography variant="body2">
						<strong>{liveLabel}:</strong>{" "}
						{liveNoisy === undefined ? "-" : formatMetricValue(liveNoisy)}
					</Typography>
				</Box>
			</Paper>

			<DPLaplaceMeanGraph
				trueMean={trueValue}
				dpMean={dpValue}
				sensitivity={sensitivity}
				epsilon0={epsilon0}
				liveNoisyValue={liveNoisy}
				metricLabel={metricLabel}
				trueSeriesLabel={trueLabel}
				dpSeriesLabel={dpLabel}
				liveSeriesLabel={`Selected noisy ${metricLabel.toLowerCase()}`}
			/>

			<Box sx={{ mt: 2 }}>
				<EpsilonSlider />
			</Box>
		</Box>
	);
};

const DPHistogramSection = ({ result }: { result: QueryResultPayload }) => {
	const dispatch = useDispatch<AppDispatch>();
	const epsilon = useSelector((state: RootState) => state.epsilonSlider.value);
	const precomputed = result.epsilon_slider_precomputed;
	const epsilon0 = precomputed?.base_epsilon ?? result.epsilon ?? DEFAULT_EPSILON;
	const selectedPrecomputed = getClosestPrecomputed(precomputed?.values, epsilon);

	useEffect(() => {
		dispatch(setEpsilonValue(epsilon0));
	}, [dispatch, epsilon0]);

	const trueHistogram =
		precomputed?.true_histogram ?? result.true_histogram ?? result.histogram ?? [];
	const noisyHistogram =
		selectedPrecomputed?.noisy_histogram ??
		precomputed?.base_noisy_histogram ??
		result.histogram ??
		[];
	const roundedTrueHistogram = trueHistogram.map((value) => Math.round(value));
	const roundedNoisyHistogram = noisyHistogram.map((value) => Math.round(value));

	return (
		<Box sx={{ p: 3 }}>
			<Paper sx={{ p: 2, mb: 3 }}>
				<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
					Histogram Values
				</Typography>
				<QueryEpsilonInfo baseEpsilon={epsilon0} selectedEpsilon={epsilon} />
				<Typography variant="body2" color="text.secondary">
					Blue bars: true bins, thin red bars: noisy bins at selected epsilon.
				</Typography>
			</Paper>

			<BarChart
				binLabels={result.bin_labels ?? []}
				histogram={roundedNoisyHistogram}
				trueHistogram={roundedTrueHistogram}
				noisyHistogram={roundedNoisyHistogram}
				attribute={result.attribute as string | undefined}
			/>

			<Box sx={{ mt: 2 }}>
				<EpsilonSlider />
			</Box>
		</Box>
	);
};

const parseEntryToQueryItems = (entryKey: string, entryResult: any): OutputQueryItem[] => {
	if (!entryResult) return [];

	if (entryResult.multi_query && Array.isArray(entryResult.query_results)) {
		return entryResult.query_results
			.map((queryEntry: any, index: number) => {
				const result = queryEntry?.result;
				const queryName = queryEntry?.query || result?.query;
				if (!result || !queryName) return null;
				return {
					key: `${entryKey}-${queryEntry?.index ?? index}`,
					title: `${index + 1}. ${queryEntry?.name || queryName}`,
					query: queryName,
					result,
				};
			})
			.filter(Boolean) as OutputQueryItem[];
	}

	if (entryResult.query) {
		return [
			{
				key: entryKey,
				title: QUERY_TITLES[entryResult.query as string] ?? entryResult.query,
				query: entryResult.query,
				result: entryResult,
			},
		];
	}

	return [];
};

const getDPQueryExplanation = (result: QueryResultPayload): string => {
	const query = (result.query || "").toLowerCase();
	const level = (result.privacy_level || "item").toString();
	if (query === "mean") {
		return `${level}-level mean of ${result.attribute || "selected attribute"} across the dataset.`;
	}
	if (query === "count") {
		const filter = (result.count_filter || {}) as Record<string, unknown>;
		const attr = String(filter.attribute || "selected attribute");
		const op = String(filter.operator || ">");
		const value = String(filter.value ?? "");
		return `${level}-level count of records/users where ${attr} ${op} ${value}.`;
	}
	if (query === "histogram") {
		return `${level}-level histogram distribution for ${result.attribute || "selected attribute"}.`;
	}
	if (query === KMEANS_QUERY) {
		const attributes = Array.isArray(result.attributes)
			? (result.attributes as string[])
			: [];
		const pair = attributes.length === 2 ? attributes.join(" and ") : "the selected attributes";
		return `${level}-level k-means: ${result.K ?? "K"} clusters over ${pair}, each a representative point standing for an approximate number of records.`;
	}
	return "Differential privacy query result.";
};

const DPOutput = () => {
	const output = useSelector(getOutput);
	const results = output?.results;
	const legacyResult = output?.result;
	const [activeTab, setActiveTab] = useState(0);

	const queryItems = useMemo(() => {
		const items: OutputQueryItem[] = [];
		if (results && Object.keys(results).length > 0) {
			Object.entries(results).forEach(([filename, entry]: [string, any]) => {
				if (entry?.status !== "success") return;
				const entryItems = parseEntryToQueryItems(
					filename.replace(/\.json$/, ""),
					entry?.result,
				);
				items.push(...entryItems);
			});
		}

		if (items.length === 0 && legacyResult) {
			items.push(...parseEntryToQueryItems("result", legacyResult));
		}

		return items;
	}, [legacyResult, results]);

	useEffect(() => {
		if (activeTab >= queryItems.length) {
			setActiveTab(0);
		}
	}, [activeTab, queryItems.length]);

	const cumulativeEpsilon =
		output?.cumulative_epsilon_budget ??
		(Object.values(results || {}).find(
			(entry: any) => entry?.result?.cumulative_epsilon_budget,
		) as any)?.result?.cumulative_epsilon_budget;

	if (queryItems.length === 0) {
		// A finished run that carries an output container but no query result is an
		// inconsistent state rather than an expected one: the enclave preserves the
		// application's result alongside outputs.direct, and omits outputs.direct
		// entirely for a query-only run. Worth naming when it happens, because "no
		// data" would suggest the user should re-run, and they shouldn't.
		const isDirectWithoutQueryResult = Boolean(
			(output as { outputs?: { direct?: unknown } })?.outputs?.direct
		);

		return (
			<Box sx={{ p: 3 }}>
				{isDirectWithoutQueryResult ? (
					<Alert severity="warning">
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							This run finished, but returned no query result
						</Typography>
						<Typography variant="body2">
							The secure environment reported an encrypted output file instead of the
							differentially private query result, so there is nothing to display.
							Re-running is unlikely to change it — this needs looking at rather
							than retrying.
						</Typography>
					</Alert>
				) : (
					<Typography variant="body1" color="text.secondary">
						No output data available.
					</Typography>
				)}
			</Box>
		);
	}

	const activeItem = queryItems[activeTab];
	const activeQuery = activeItem?.query;
	const activeResult = activeItem?.result;
	const queryExplanation = activeResult ? getDPQueryExplanation(activeResult) : "-";

	return (
		<Box>
			{cumulativeEpsilon !== undefined && (
				<Paper sx={{ p: 2, m: 3 }}>
					<Typography variant="subtitle1" fontWeight="bold">
						Cumulative Epsilon Budget: {Number(cumulativeEpsilon).toFixed(4)}
					</Typography>
				</Paper>
			)}

			<Tabs
				value={activeTab}
				onChange={(_, newValue) => setActiveTab(newValue)}
				variant="scrollable"
				scrollButtons="auto"
				sx={{ px: 3 }}
			>
				{queryItems.map((item) => (
					<Tab key={item.key} label={item.title} />
				))}
			</Tabs>

			<Accordion sx={{ mx: 3, mt: 2 }} defaultExpanded={false}>
				<AccordionSummary expandIcon={<ExpandMoreIcon />}>
					<Typography fontWeight={700}>Query Summary</Typography>
				</AccordionSummary>
				<AccordionDetails>
					<Table size="small">
						<TableBody>
							<TableRow>
								<TableCell sx={{ fontWeight: 700, width: "32%" }}>Query</TableCell>
								<TableCell>{activeResult?.query || "-"}</TableCell>
							</TableRow>
							<TableRow>
								<TableCell sx={{ fontWeight: 700 }}>Privacy Level</TableCell>
								<TableCell>{(activeResult?.privacy_level as string) || "-"}</TableCell>
							</TableRow>
							<TableRow>
								<TableCell sx={{ fontWeight: 700 }}>Epsilon</TableCell>
								<TableCell>
									{activeResult?.epsilon !== undefined
										? Number(activeResult.epsilon).toFixed(4)
										: "-"}
								</TableCell>
							</TableRow>
							<TableRow>
								<TableCell sx={{ fontWeight: 700 }}>Query Explanation</TableCell>
								<TableCell>{queryExplanation}</TableCell>
							</TableRow>
						</TableBody>
					</Table>
				</AccordionDetails>
			</Accordion>

			{activeQuery === "mean" && (
				<DPLaplaceSection
					result={activeResult}
					metricLabel="Mean"
					trueLabel="True Mean"
					dpLabel="DP Mean"
				/>
			)}

			{activeQuery === "count" && (
				<DPLaplaceSection
					result={activeResult}
					metricLabel="Count"
					trueLabel="True Count"
					dpLabel="DP Count"
				/>
			)}

			{activeQuery === "histogram" && <DPHistogramSection result={activeResult} />}

			{activeQuery === KMEANS_QUERY && (
				<DPKmeansSection result={activeResult as KmeansResultPayload} />
			)}
		</Box>
	);
};

export default DPOutput;

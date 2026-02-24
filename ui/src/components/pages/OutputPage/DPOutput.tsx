import { useEffect } from "react";
import { useSelector, useDispatch } from "react-redux";
import { RootState, AppDispatch } from "@/store/store";
import { getOutput } from "@/store/output/outputSlice";
import { setEpsilonValue } from "@/store/epsilonSlider/epsilonSliderSlice";
import BarChart from "@/components/ReusableComponents/Echarts/BarChart";
import DPLaplaceMeanGraph from "@/components/ReusableComponents/Echarts/DPLaplaceMeanGraph";
import EpsilonSlider from "@/components/ReusableComponents/EpsilonSlider/threeDecimalEps";
import { computeLiveNoisy } from "@/utils/laplacePdf";
import { Box, Typography, Paper } from "@mui/material";

const DEFAULT_EPSILON = 0.1;

type ResultsEntry = {
	status?: string;
	result?: {
		query?: string;
		true_mean?: number;
		dp_mean?: number;
		sensitivity?: number;
		epsilon?: number;
		bin_labels?: string[];
		histogram?: number[];
		attribute?: string;
		[k: string]: unknown;
	};
};

interface MeanResult {
	true_mean: number;
	dp_mean: number;
	sensitivity: number;
	epsilon?: number;
}

const DPMeanSection = ({
	label,
	result,
}: {
	label?: string;
	result: MeanResult;
}) => {
	const dispatch = useDispatch<AppDispatch>();
	const epsilon = useSelector((state: RootState) => state.epsilonSlider.value);
	const { true_mean, dp_mean, sensitivity, epsilon: epsilon0 = DEFAULT_EPSILON } = result;

	useEffect(() => {
		dispatch(setEpsilonValue(epsilon0));
	}, [dispatch, epsilon0]);

	const b = Math.max(1e-12, sensitivity / Math.max(1e-6, epsilon));
	const liveNoisy = computeLiveNoisy(true_mean, dp_mean, sensitivity, epsilon0, epsilon);

	return (
		<Box sx={{ p: 3 }}>
			<Paper sx={{ p: 2, mb: 3 }}>
				<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
					Values
				</Typography>
				<Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
					<Typography variant="body2">
						<strong>True Mean:</strong> {true_mean.toFixed(4)}
					</Typography>
					<Typography variant="body2">
						<strong>DP Mean:</strong> {dp_mean.toFixed(4)}
					</Typography>
					<Typography variant="body2">
						<strong>b:</strong> {b.toFixed(4)}
					</Typography>
					<Typography variant="body2">
						<strong>Live Noisy Mean:</strong> {liveNoisy.toFixed(4)}
					</Typography>
				</Box>
			</Paper>
			<DPLaplaceMeanGraph
				trueMean={true_mean}
				dpMean={dp_mean}
				sensitivity={sensitivity}
				epsilon0={epsilon0}
			/>
			<Box sx={{ mt: 2 }}>
				<EpsilonSlider />
			</Box>
		</Box>
	);
};

const DPOutput = () => {
	const output = useSelector(getOutput);
	const results = output?.results;
	const legacyResult = output?.result;

	const entries: [string, ResultsEntry][] =
		results && Object.keys(results).length > 0
			? Object.entries(results).filter(
					([, e]) => (e as ResultsEntry)?.status === "success" && (e as ResultsEntry)?.result
			  ) as [string, ResultsEntry][]
			: [];

	if (entries.length > 0) {
		return (
			<Box>
				{entries.map(([filename, entry]) => {
					const r = entry.result!;
					const label = filename.replace(/\.json$/, "");
					if (r.query === "mean") {
						return (
							<DPMeanSection
								key={filename}
								label={label}
								result={{
									true_mean: r.true_mean ?? 0,
									dp_mean: r.dp_mean ?? 0,
									sensitivity: r.sensitivity ?? 0,
									epsilon: r.epsilon,
								}}
							/>
						);
					}
					if (r.query === "histogram") {
						const binLabels = r.bin_labels ?? [];
						const histogram = r.histogram ?? [];
						if (!binLabels.length || !histogram.length) return null;
						return (
							<Box key={filename} sx={{ p: 3 }}>
								{label && (
									<Typography variant="subtitle1" fontWeight="bold" gutterBottom>
										{label}
									</Typography>
								)}
								<BarChart
									binLabels={binLabels}
									histogram={histogram}
									attribute={r.attribute as string | undefined}
								/>
							</Box>
						);
					}
					return null;
				})}
			</Box>
		);
	}

	if (legacyResult) {
		const r = legacyResult as ResultsEntry["result"];
		if (r?.query === "mean") {
			return (
				<DPMeanSection
					result={{
						true_mean: r.true_mean ?? 0,
						dp_mean: r.dp_mean ?? 0,
						sensitivity: r.sensitivity ?? 0,
						epsilon: r.epsilon,
					}}
				/>
			);
		}
		if (r?.query === "histogram") {
			const binLabels = r.bin_labels ?? [];
			const histogram = r.histogram ?? [];
			if (binLabels.length && histogram.length) {
				return (
					<Box sx={{ p: 3 }}>
						<BarChart
							binLabels={binLabels}
							histogram={histogram}
							attribute={r.attribute as string | undefined}
						/>
					</Box>
				);
			}
		}
	}

	return (
		<Box sx={{ p: 3 }}>
			<Typography variant="body1" color="text.secondary">
				No output data available.
			</Typography>
		</Box>
	);
};

export default DPOutput;

import { useEffect, useContext, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { FormValuesContext } from "@/components/pages";
import { AppDispatch, RootState } from "@/store/store";
import { fetchOutput, getOutput, getOutputStatus } from "@/store/output/outputSlice";
import { Box, Typography, Alert, CircularProgress, Card, CardContent } from "@mui/material";
import KAnonOutput from "./KAnonOutput";
import DPOutput from "./DPOutput";
import axios from "axios";
import { tee_url } from "@/environments/environments";
import "./outputPage.scss";

const POLLING_INTERVAL = 3000; // 3 seconds
const RUN_HISTORY_KEY = "spider.runHistory";
const HISTORY_OUTPUT_MODE_KEY = "spider.historyOutputMode";
const RUN_HISTORY_ENDPOINT = `${tee_url.url}/enclave/run-history`;

type RunHistoryItem = {
	id: string;
	ranAt: string;
	flow: string;
	status: string;
	outputSnapshot?: unknown;
	formSnapshot?: unknown;
};

const normalizeRunHistory = (payload: unknown): RunHistoryItem[] => {
	if (Array.isArray(payload)) return payload as RunHistoryItem[];
	if (
		payload &&
		typeof payload === "object" &&
		Array.isArray((payload as { history?: unknown }).history)
	) {
		return (payload as { history: RunHistoryItem[] }).history;
	}
	return [];
};

const readLocalRunHistory = (): RunHistoryItem[] => {
	try {
		const local = JSON.parse(localStorage.getItem(RUN_HISTORY_KEY) || "[]");
		return Array.isArray(local) ? (local as RunHistoryItem[]) : [];
	} catch {
		return [];
	}
};

const OutputPage = () => {
	const dispatch = useDispatch<AppDispatch>();
	const values = useContext(FormValuesContext);
	const output = useSelector(getOutput);
	const status = useSelector(getOutputStatus);
	const pageStep = useSelector((state: RootState) => state.counter.value);
	const isDPFlow = values?.operations?.includes("dp");
	const hasRecordedSuccessRef = useRef(false);
	const isHistoryOutputMode =
		pageStep === 12 && sessionStorage.getItem(HISTORY_OUTPUT_MODE_KEY) === "true";
	const inferredDPFlow =
		isDPFlow ||
		Boolean(output?.results) ||
		Boolean(output?.result?.query) ||
		Boolean(output?.result?.multi_query);

	useEffect(() => {
		// Initial fetch
		if (isHistoryOutputMode) return;
		dispatch(fetchOutput());
	}, [dispatch, isHistoryOutputMode]);

	useEffect(() => {
		if (isHistoryOutputMode) return;
		const hydrateRunHistory = async () => {
			try {
				const res = await axios.get(RUN_HISTORY_ENDPOINT, {
					params: { limit: 50 },
				});
				const remoteHistory = normalizeRunHistory(res.data).slice(0, 50);
				if (remoteHistory.length > 0) {
					localStorage.setItem(RUN_HISTORY_KEY, JSON.stringify(remoteHistory));
				}
			} catch {
				// Keep local storage history when remote history API is unavailable.
			}
		};
		void hydrateRunHistory();
	}, [isHistoryOutputMode]);

	useEffect(() => {
		// Set up polling if status is processing
		if (isHistoryOutputMode) return;
		if (output?.status !== "processing") {
			return;
		}
		hasRecordedSuccessRef.current = false;

		const intervalId = setInterval(() => {
			dispatch(fetchOutput());
		}, POLLING_INTERVAL);

		return () => {
			clearInterval(intervalId);
		};
	}, [dispatch, isHistoryOutputMode, output?.status]);

	useEffect(() => {
		if (isHistoryOutputMode) return;
		if (output?.status !== "success" || hasRecordedSuccessRef.current) return;
		const now = new Date();
		let formSnapshot: unknown = null;
		try {
			formSnapshot = JSON.parse(JSON.stringify(values || {}));
		} catch {
			formSnapshot = values || null;
		}
		const entry = {
			id: `${now.getTime()}-${Math.random().toString(16).slice(2, 8)}`,
			ranAt: now.toISOString(),
			flow: isDPFlow ? "Differential Privacy" : "K-Anonymization",
			status: "success",
			outputSnapshot: output,
			formSnapshot,
		};
		const syncRunHistory = async () => {
			let existingHistory = readLocalRunHistory();
			try {
				const res = await axios.get(RUN_HISTORY_ENDPOINT, {
					params: { limit: 50 },
				});
				existingHistory = normalizeRunHistory(res.data);
			} catch {
				// Use local history if remote API is unavailable.
			}

			const next = [
				entry,
				...existingHistory.filter((historyEntry) => historyEntry.id !== entry.id),
			].slice(0, 50);
			localStorage.setItem(RUN_HISTORY_KEY, JSON.stringify(next));

			try {
				await axios.post(RUN_HISTORY_ENDPOINT, {
					history: next,
				});
			} catch {
				// Keep local copy even if remote save fails.
			}
		};
		void syncRunHistory();
		hasRecordedSuccessRef.current = true;
	}, [isDPFlow, isHistoryOutputMode, output, output?.status, values]);

	const renderProcessingState = () => (
		<Box sx={{ p: 3 }}>
			<Card>
				<CardContent>
					<Box
						sx={{
							display: "flex",
							flexDirection: "column",
							alignItems: "center",
							gap: 2,
						}}
					>
						<CircularProgress />
						<Typography variant="h6" color="primary">
							Processing
						</Typography>
						<Typography variant="body1" color="text.secondary" align="center">
							{output?.message || "Pipeline is still running. Status will be available once processing completes."}
						</Typography>
					</Box>
				</CardContent>
			</Card>
		</Box>
	);

	const renderErrorState = () => {
		if (!output?.error) return null;

		const { error } = output;

		return (
			<Box sx={{ p: 3 }}>
				<Card>
					<CardContent>
						<Alert severity="error" sx={{ mb: 2 }}>
							<Typography variant="h6" gutterBottom>
								{error.message || "An error occurred"}
							</Typography>
							{error.code && (
								<Typography variant="body2" color="text.secondary" gutterBottom>
									Error Code: {error.code}
								</Typography>
							)}
							{error.details && (
								<Box sx={{ mt: 2 }}>
									<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
										Details:
									</Typography>
									<Typography variant="body2" color="text.secondary">
										{error.details}
									</Typography>
								</Box>
							)}
							{error.suggested_fix && (
								<Box sx={{ mt: 2 }}>
									<Typography variant="subtitle2" fontWeight="bold" gutterBottom>
										Suggested Fix:
									</Typography>
									<Typography
										variant="body2"
										component="pre"
										sx={{
											whiteSpace: "pre-wrap",
											wordBreak: "break-word",
											backgroundColor: "rgba(0, 0, 0, 0.05)",
											padding: 2,
											borderRadius: 1,
											marginTop: 1,
										}}
									>
										{error.suggested_fix}
									</Typography>
								</Box>
							)}
						</Alert>
					</CardContent>
				</Card>
			</Box>
		);
	};

	const renderSuccessState = () => {
		if (inferredDPFlow) {
			return <DPOutput />;
		}
		return <KAnonOutput />;
	};

	return (
		<>

			<br />
			{status === "pending" && !output ? (
				<Box
					sx={{
						display: "flex",
						justifyContent: "center",
						alignItems: "center",
						minHeight: "400px",
					}}
				>
					<CircularProgress />
				</Box>
			) : output?.status === "processing" ? (
				renderProcessingState()
			) : output?.status === "error" ? (
				renderErrorState()
			) : output?.status === "success" ? (
				<>
					<Box sx={{ px: 3, pt: 2 }}>
						<Alert
							severity="success"
							sx={{
								mb: 2,
								"& .MuiAlert-icon": {
									alignItems: "flex-start",
									mt: "7.5px",
								},
							}}
						>
							<Typography variant="subtitle1" fontWeight={500} fontSize={21}>
								Successfully completed anonymisation
							</Typography>
							<Typography variant="body2" color="text.secondary" mt={1}>
								Your data has been successfully anonymised. You can access the output data from the output blob.
							</Typography>
						</Alert>
					</Box>
					{renderSuccessState()}
				</>
			) : (
				<Box sx={{ p: 3 }}>
					<Typography variant="body1" color="text.secondary">
						No output data available. Please run the pipeline first.
					</Typography>
				</Box>
			)}

		</>
	);
};

export default OutputPage;

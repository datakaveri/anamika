import { useEffect, useContext, useRef, useState } from "react";
import { useTheme } from "@mui/material/styles";
import { useDispatch, useSelector } from "react-redux";
import { FormValuesContext } from "@/components/pages";
import { AppDispatch, RootState } from "@/store/store";
import { fetchOutput, getOutput, getOutputStatus, getOutputError } from "@/store/output/outputSlice";
import { decodeJwtPayload } from "@/utils/authStorage";
import { Box, Typography, Alert, Card, CardContent, Button, Skeleton } from "@mui/material";
import KAnonOutput from "./KAnonOutput";
import DPOutput from "./DPOutput";
import DicomOutput from "./DicomOutput";
import ImageOutput from "./ImageOutput";
import DirectOutput from "./DirectOutput";
import { getLocalDatasetFormat } from "@/store/localDataset/localDatasetSlice";
import { getIsDirectUpload } from "@/store/directUpload/directUploadSlice";
import { pollJob, fetchJobEvents, cancelJob, JOB_ID_KEY } from "@/store/jobs/jobsSlice";
import JobProgress from "@/components/ReusableComponents/JobProgress/JobProgress";
import SecureDataLink from "@/components/ReusableComponents/SecureDataLink/SecureDataLink";
import ReportIssueDialog from "@/components/ReusableComponents/ReportIssue/ReportIssueDialog";
import BugReportIcon from "@mui/icons-material/BugReport";
import { isTerminalJobState } from "@/types/jobTypes";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { setPass1Result, getSkaldSelectedCell } from "@/store/skaldPass/skaldPassSlice";
import { clearEncryptedBundle } from "@/store/encryption/encryptionSlice";
import { selectAccessToken } from "@/store/auth/authSlice";
import { getInputBlobUrl } from "@/store/blobUrls/blobUrlsSlice";
import ParameterGrid from "@/components/pages/KAnonymization/SKALD/ParameterGrid";
import { Pass1Response } from "@/types/skaldPassTypes";
import "./outputPage.scss";

const POLLING_INTERVAL = 3000; // 3 seconds
// ~90s of grace for the enclave to encrypt and upload the output container.
const MAX_DIRECT_OUTPUT_WAIT_TICKS = 30;
const RUN_HISTORY_KEY = "spider.runHistory";
const HISTORY_OUTPUT_MODE_KEY = "spider.historyOutputMode";

type RunHistoryItem = {
	id: string;
	ranAt: string;
	flow: string;
	status: string;
	outputSnapshot?: unknown;
	formSnapshot?: unknown;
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
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const values = useContext(FormValuesContext);
	const output = useSelector(getOutput);
	const status = useSelector(getOutputStatus);
	const outputError = useSelector(getOutputError);
	const pageStep = useSelector((state: RootState) => state.counter.value);
	const isDPFlow = values?.operations?.includes("dp");
	const hasRecordedSuccessRef = useRef(false);
	const isHistoryOutputMode =
		pageStep === 13 && sessionStorage.getItem(HISTORY_OUTPUT_MODE_KEY) === "true";
	const inferredDPFlow =
		isDPFlow ||
		Boolean(output?.results) ||
		Boolean(output?.result?.query) ||
		Boolean(output?.result?.multi_query);

	const selectedCell = useSelector(getSkaldSelectedCell);
	const accessToken = useSelector(selectAccessToken);
	const inputBlobUrl = useSelector(getInputBlobUrl);
	const datasetFormat = useSelector(getLocalDatasetFormat);
	const isImageFlow =
		datasetFormat === "image" ||
		String(output?.application ?? "").toLowerCase() === "skald-image" ||
		Boolean(output?.outputs?.image);

	const isDicomFlow =
		datasetFormat === "dicom" ||
		String(output?.application ?? "").toLowerCase() === "skald-dicom" ||
		Boolean(output?.outputs?.dicom);

	// Either the flag is still in Redux (same session) or the enclave reported a
	// direct output — after a reload only the latter survives.
	const isDirectUploadMode = useSelector(getIsDirectUpload);
	const isDirectFlow = isDirectUploadMode || Boolean(output?.outputs?.direct);

	// Pass 1 result: status.json has phase="awaiting_pass2", data lives in output.outputs
	const isPass1Result =
		output?.status === "success" &&
		output?.phase === "awaiting_pass2" &&
		Array.isArray(output?.outputs?.parameter_grid);
	const pass1Output = output?.outputs as unknown as Pass1Response;

	const PASS1_RESULTS_KEY = "spider.pass1Results";
	const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

	const getUserKey = (token: string | null): string => {
		if (!token) return "anonymous";
		const payload = decodeJwtPayload(token);
		return payload?.sub || payload?.email || token.slice(0, 24);
	};

	const handleConfigurePass2 = () => {
		dispatch(setPass1Result(pass1Output));
		dispatch(clearEncryptedBundle());
		dispatch(incrementByAmount(6));
	};

	const handleSaveForLater = () => {
		const blobUrl = inputBlobUrl || sessionStorage.getItem("spider.blobUrl") || "";
		const userId = getUserKey(accessToken);
		const datasetId = blobUrl;
		const entry = {
			userId,
			datasetId,
			blobUrl,
			savedAt: new Date().toISOString(),
			pass1Result: pass1Output,
		};
		try {
			const raw = localStorage.getItem(PASS1_RESULTS_KEY);
			const all = raw ? JSON.parse(raw) : [];
			const cutoff = Date.now() - THIRTY_DAYS_MS;
			const filtered = all.filter(
				(e: typeof entry) =>
					!(e.userId === userId && e.datasetId === datasetId) &&
					new Date(e.savedAt).getTime() > cutoff,
			);
			localStorage.setItem(PASS1_RESULTS_KEY, JSON.stringify([entry, ...filtered]));
		} catch {}
		dispatch(incrementByAmount(1));
	};

	const handleSkipPass2 = () => {
		dispatch(incrementByAmount(1));
	};

	const handleCellClickOnOutput = (k: number, suppressionLimit: number) => {
		dispatch(setPass1Result({ ...pass1Output, k_optimal: k, suppression_limit: suppressionLimit }));
	};

	useEffect(() => {
		// Legacy runs only: those with no job id at all.
		//
		// A job-backed run gets its result from the job poll (see the reducer in
		// outputSlice) — the middleware returns the enclave's status payload on
		// GET /jobs/<id>. The global endpoint is kept for pre-job runs and for the
		// manual "Check again" button, but nothing on the automatic path uses it:
		// it answers about whichever enclave replied, which is meaningless once
		// several enclaves serve several users.
		if (isHistoryOutputMode) return;
		if (sessionStorage.getItem(JOB_ID_KEY)) return;
		dispatch(fetchOutput());
	}, [dispatch, isHistoryOutputMode]);

	// Poll the job, not a global status endpoint.
	//
	// With several enclaves and a queue there is no single "current run" any more:
	// /enclave/status would answer about whichever enclave happened to reply, which
	// is meaningless when someone else's job is running on it. The job id is the
	// only thing that identifies this user's work.
	const jobId = useSelector((state: RootState) => state.jobs.currentJobId)
		|| sessionStorage.getItem(JOB_ID_KEY);
	const jobState = useSelector((state: RootState) => state.jobs.state);
	const queuePosition = useSelector((state: RootState) => state.jobs.queuePosition);
	const jobError = useSelector((state: RootState) => state.jobs.error);
	const jobEvents = useSelector((state: RootState) => state.jobs.events);
	const [cancelling, setCancelling] = useState(false);
	const [reportOpen, setReportOpen] = useState(false);

	const handleCancelJob = async () => {
		if (!jobId) return;
		setCancelling(true);
		try {
			await dispatch(cancelJob(jobId)).unwrap();
		} catch {
			// The slice records the reason; a failed cancel usually means the job
			// reached a terminal state on its own while the request was in flight.
		} finally {
			setCancelling(false);
		}
	};

	useEffect(() => {
		if (isHistoryOutputMode || !jobId) return;
		if (isTerminalJobState(jobState)) return;

		dispatch(pollJob(jobId));
		const id = setInterval(() => {
			dispatch(pollJob(jobId));
		}, POLLING_INTERVAL);
		return () => clearInterval(id);
	}, [dispatch, isHistoryOutputMode, jobId, jobState]);

	// The transition history is a far better progress display than a step counter,
	// and it only changes on state changes — so fetch it on each one, not on a timer.
	useEffect(() => {
		if (isHistoryOutputMode || !jobId || !jobState) return;
		dispatch(fetchJobEvents(jobId));
	}, [dispatch, isHistoryOutputMode, jobId, jobState]);

	// No fetch on COMPLETED any more.
	//
	// The very poll that reported COMPLETED also carried `result`, so the payload
	// is already in the output slice by the time this would have run. Fetching
	// again asked the singleton endpoint for something we had — and by then the
	// enclave is often already deallocated, which is what produced "the enclave
	// status service is unreachable" on a job that had in fact succeeded.

	// The enclave flips status to "success" when the pipeline finishes, but in
	// direct mode it still has to encrypt the result and upload it to blob before
	// outputs.direct exists. Stopping the moment status turns "success" catches
	// that gap and leaves the page permanently showing "no output location",
	// because nothing ever re-fetches. Keep polling until the block appears.
	//
	// Except for a DP run, which has no container to wait for: its answer is the
	// query result in status.json, and the enclave deliberately omits
	// outputs.direct for a query-only run rather than inventing an empty one. Left
	// in, this polled for ~90s after the result was already on screen.
	const awaitingDirectOutput =
		isDirectFlow &&
		!inferredDPFlow &&
		output?.status === "success" &&
		!output?.outputs?.direct;
	const directWaitTicksRef = useRef(0);

	useEffect(() => {
		// Set up polling if status is processing
		if (isHistoryOutputMode) return;
		const isProcessing = output?.status === "processing";
		if (!isProcessing && !awaitingDirectOutput) {
			return;
		}
		if (isProcessing) {
			hasRecordedSuccessRef.current = false;
			directWaitTicksRef.current = 0;
		}

		const intervalId = setInterval(() => {
			if (awaitingDirectOutput) {
				directWaitTicksRef.current += 1;
				// Bounded: if the block never arrives, stop rather than poll forever.
				if (directWaitTicksRef.current > MAX_DIRECT_OUTPUT_WAIT_TICKS) {
					clearInterval(intervalId);
					return;
				}
			}
			// Re-poll the JOB. `outputs.direct` appears in the enclave's status
			// after it encrypts and uploads, and the middleware re-reads that on
			// each callback — so the job poll is the same signal without the
			// singleton's failure modes.
			if (jobId) dispatch(pollJob(jobId));
		}, POLLING_INTERVAL);

		return () => {
			clearInterval(intervalId);
		};
	}, [dispatch, isHistoryOutputMode, output?.status, awaitingDirectOutput, jobId]);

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
		// Local only. The server's own job list (GET /jobs) is the source of truth
		// for history now; this cache just keeps the last-viewed output snapshot
		// around for instant re-display, which the job list does not carry.
		const next = [
			entry,
			...readLocalRunHistory().filter((historyEntry) => historyEntry.id !== entry.id),
		].slice(0, 50);
		try {
			localStorage.setItem(RUN_HISTORY_KEY, JSON.stringify(next));
		} catch {
			/* quota or private mode — the cache is best-effort */
		}
		hasRecordedSuccessRef.current = true;
	}, [isDPFlow, isHistoryOutputMode, output, output?.status, values]);

	/**
	 * What the job is actually doing, in the user's terms.
	 *
	 * QUEUED with a position is the case worth spelling out: with several users
	 * sharing five enclaves, "waiting behind 3 jobs" and "frozen" look identical
	 * unless the queue position is on screen.
	 */
	const jobStateMessage = (): string | null => {
		switch (jobState) {
			case "QUEUED":
				return queuePosition && queuePosition > 0
					? `Queued — ${queuePosition} ${queuePosition === 1 ? "job" : "jobs"} ahead of yours. ` +
							`You can close this tab; the result will be waiting in your run history.`
					: "Queued — waiting for a secure environment to free up. You can close this tab.";
			case "KEYED":
			case "DISPATCHING":
				return "A secure environment has been assigned and is starting your job…";
			case "RUNNING":
				return "Running inside the secure environment — this may take a few minutes…";
			default:
				return null;
		}
	};

	const renderProcessingState = () => (
		<Box sx={{ p: 3 }}>
			<JobProgress
				jobId={jobId}
				state={jobState}
				queuePosition={queuePosition}
				events={jobEvents}
				error={jobState === "FAILED" ? jobError : null}
				onCancel={handleCancelJob}
				cancelling={cancelling}
			/>
			{jobState === "FAILED" && jobError && (
				<Alert severity="error" sx={{ mb: 2 }}>
					{jobError}
				</Alert>
			)}
			<Typography variant="body2" sx={{ color: isDark ? "primary.main" : "#1d4ed8", fontWeight: 500, mb: 2, textAlign: "center" }}>
				{jobStateMessage() || output?.message || "Pipeline running — this may take a few minutes…"}
			</Typography>

			{/* Dead time with nothing to do is the natural moment to read the
			  * walkthrough. It opens in a dialog, so this page stays mounted and
			  * keeps polling the job underneath it. */}
			<SecureDataLink sx={{ mb: 3 }} note="Opens here — your job keeps running behind it." />

			{/* Animated pipeline stages */}
			<Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 0, mb: 4, flexWrap: "nowrap", overflow: "hidden" }}>
				{[
					{ label: "Encrypt",   icon: "🔐" },
					{ label: "Transfer",  icon: "📡" },
					{ label: "Anonymise", icon: "🛡️" },
					{ label: "Output",    icon: "✅" },
				].map((stage, i) => (
					<Box key={stage.label} sx={{ display: "flex", alignItems: "center" }}>
						{/* Stage node */}
						<Box
							sx={{
								display: "flex",
								flexDirection: "column",
								alignItems: "center",
								gap: 0.75,
								"@keyframes stage-pulse": {
									"0%, 100%": { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(99,102,241,0.4)" },
									"50%": { transform: "scale(1.08)", boxShadow: "0 0 0 8px rgba(99,102,241,0)" },
								},
								animation: `stage-pulse 2.4s ease-in-out ${i * 0.6}s infinite`,
							}}
						>
							<Box
								sx={{
									width: 56,
									height: 56,
									borderRadius: "50%",
									background: isDark
										? "linear-gradient(135deg, rgba(99,102,241,0.18), rgba(139,92,246,0.18))"
										: "linear-gradient(135deg, #eef2ff, #e0e7ff)",
									border: isDark ? "2px solid rgba(99,102,241,0.55)" : "2px solid #6366f1",
									display: "flex",
									alignItems: "center",
									justifyContent: "center",
									fontSize: "1.4rem",
								}}
							>
								{stage.icon}
							</Box>
							<Typography variant="caption" sx={{ fontWeight: 600, color: isDark ? "text.secondary" : "#4338ca", fontSize: "0.68rem" }}>
								{stage.label}
							</Typography>
						</Box>

						{/* Connector with animated packet — except after last node */}
						{i < 3 && (
							<Box sx={{ position: "relative", width: 52, height: 4, mx: 0.5, flexShrink: 0 }}>
								{/* Track */}
								<Box sx={{ position: "absolute", top: "50%", left: 0, right: 0, height: 2, background: isDark ? "rgba(99,102,241,0.35)" : "#c7d2fe", borderRadius: 1, transform: "translateY(-50%)" }} />
								{/* Moving packet */}
								<Box
									sx={{
										position: "absolute",
										top: "50%",
										width: 8,
										height: 8,
										borderRadius: "50%",
										background: "#4f46e5",
										transform: "translateY(-50%)",
										"@keyframes packet-flow": {
											"0%":   { left: 0,    opacity: 0 },
											"15%":  { opacity: 1 },
											"85%":  { opacity: 1 },
											"100%": { left: "calc(100% - 8px)", opacity: 0 },
										},
										animation: `packet-flow 1.8s ease-in-out ${i * 0.45}s infinite`,
										boxShadow: "0 0 6px rgba(79,70,229,0.7)",
									}}
								/>
							</Box>
						)}
					</Box>
				))}
			</Box>

			{/* Fading skeleton rows below */}
			<Skeleton variant="rounded" height={40} sx={{ mb: 1, borderRadius: 1, opacity: 0.5 }} />
			{Array.from({ length: 5 }).map((_, i) => (
				<Box key={i} sx={{ display: "flex", gap: 1, mb: 0.4 }}>
					{Array.from({ length: 5 }).map((_, j) => (
						<Skeleton key={j} variant="text" height={32} sx={{ flex: 1, opacity: 0.35 - i * 0.05 }} />
					))}
				</Box>
			))}
		</Box>
	);

	const reportButton = (
		<Button
			size="small"
			variant="outlined"
			color="inherit"
			startIcon={<BugReportIcon />}
			onClick={() => setReportOpen(true)}
			sx={{ mt: 2 }}
		>
			Report this issue
		</Button>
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
						{reportButton}
					</CardContent>
				</Card>
			</Box>
		);
	};

	const renderSuccessState = () => {
		// What the result IS first, how it travelled second.
		//
		// Direct upload used to win outright, on the reasoning that its output is
		// an encrypted blob only this browser can read. True, but it describes how
		// the bytes arrive, not what they are — and now that direct upload accepts
		// every format, a de-identified DICOM sent that way would land in the
		// generic download view: no image, no tag diff, and a tabular preview that
		// fails on a .dcm. These views resolve the direct output URL themselves and
		// decrypt through the same worker, so they work either way.
		//
		// DP sits above the direct check for the same reason and one more: a DP
		// query's result IS the JSON in status.json, not a file. There is nothing
		// for the download view to offer, so it would be a dead end rather than
		// merely a worse rendering.
		if (isImageFlow) {
			return <ImageOutput />;
		}
		if (isDicomFlow) {
			return <DicomOutput />;
		}
		if (inferredDPFlow) {
			return <DPOutput />;
		}
		if (isDirectFlow) {
			return <DirectOutput />;
		}
		return <KAnonOutput />;
	};

	/**
	 * Is there a live job whose progress we should be showing?
	 *
	 * The job state is the real signal, and now the primary one.
	 *
	 * This gate used to be `output?.status === "processing"` alone — the old
	 * global /enclave/status shape. That stopped being reachable for job-backed
	 * runs (which is every run), because `output` stayed null for the whole run,
	 * so the page fell through to a bare skeleton with no stages, no queue
	 * position and no state. The animation was never removed; the condition that
	 * showed it simply became unsatisfiable.
	 *
	 * `jobInFlight` is the honest replacement: a job that exists and has not
	 * reached a terminal state IS in flight, which is exactly what the view wants
	 * to know, and it is true from submission onward rather than only once some
	 * enclave happens to answer.
	 *
	 * The payload now arrives with the job poll itself, so `output` is populated
	 * the moment the run completes and this correctly flips to the result view.
	 * The `output.status` condition is kept for legacy runs that have no job id.
	 */
	const jobInFlight = Boolean(jobId) && !isTerminalJobState(jobState);
	const isProcessingView = output?.status === "processing" || (!isHistoryOutputMode && jobInFlight);
	const jobEnded =
		!isHistoryOutputMode &&
		Boolean(jobId) &&
		(jobState === "FAILED" || jobState === "CANCELLED");

	return (
		<>

			<br />
			{isProcessingView ? (
				renderProcessingState()
			) : (status === "pending" || status === "idle") && !output ? (
				<Box sx={{ p: 3 }}>
					<Skeleton variant="rounded" height={52} sx={{ mb: 2, borderRadius: 2 }} />
					<Skeleton variant="rounded" height={40} sx={{ mb: 2, width: "55%", borderRadius: 1 }} />
					{Array.from({ length: 8 }).map((_, i) => (
						<Box key={i} sx={{ display: "flex", gap: 1, mb: 0.5 }}>
							{Array.from({ length: 5 }).map((_, j) => (
								<Skeleton
									key={j}
									variant="text"
									height={40}
									sx={{ flex: 1, opacity: 1 - i * 0.07 }}
								/>
							))}
						</Box>
					))}
				</Box>
			) : output?.status === "error" ? (
				renderErrorState()
			) : output?.status === "success" && isPass1Result ? (
				<Box sx={{ px: 3, pt: 2 }}>
					<Alert severity="info" sx={{ mb: 2 }}>
						<Typography variant="subtitle1" fontWeight={500} fontSize={18}>
							Pass 1 complete — k&#8209;optimal = {pass1Output.k_optimal}
						</Typography>
						<Typography variant="body2" color="text.secondary" mt={0.5}>
							Optionally click a cell below to change k and suppression limit,
							then click <strong>Continue with Pass 2</strong>.
						</Typography>
					</Alert>
					<ParameterGrid
						pass1Result={pass1Output}
						selectedCell={selectedCell}
						onCellClick={handleCellClickOnOutput}
					/>
					<Box sx={{ mt: 3, display: "flex", gap: 2, flexWrap: "wrap" }}>
						<Button
							variant="contained"
							size="large"
							color="primary"
							onClick={handleConfigurePass2}
						>
							Continue with Pass 2 →
						</Button>
						<Button
							variant="outlined"
							size="large"
							color="success"
							onClick={handleSaveForLater}
						>
							Save for Later
						</Button>
						<Button
							variant="outlined"
							size="large"
							color="inherit"
							onClick={handleSkipPass2}
						>
							Skip Pass 2
						</Button>
					</Box>
				</Box>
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
			) : status === "failed" ? (
				// Distinct from "nothing has run": the request itself failed, and
				// telling the user to run the pipeline when it may already have
				// succeeded sends them to redo work for no reason.
				<Box sx={{ p: 3 }}>
					<Alert
						severity="error"
						action={
							<Button size="small" color="inherit" onClick={() => dispatch(fetchOutput())}>
								Retry
							</Button>
						}
					>
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							Could not read the run status
						</Typography>
						<Typography variant="body2">
							{outputError || "The enclave status service did not respond."}
						</Typography>
					</Alert>
					{reportButton}
				</Box>
			) : jobEnded && !output ? (
				// A job that FAILED or was CANCELLED produces no output payload, so
				// without this it lands on "please run the pipeline first" — telling
				// the user nothing ran, when in fact their run died and the reason is
				// sitting in the job's own error and event trail.
				<Box sx={{ p: 3 }}>
					<JobProgress
						jobId={jobId}
						state={jobState}
						queuePosition={queuePosition}
						events={jobEvents}
						error={jobError}
					/>
					<Alert severity={jobState === "CANCELLED" ? "warning" : "error"} sx={{ mt: 2 }}>
						<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
							{jobState === "CANCELLED" ? "This job was cancelled" : "This job failed"}
						</Typography>
						<Typography variant="body2">
							{jobError ||
								(jobState === "CANCELLED"
									? "The job was stopped before it produced a result."
									: "The enclave did not report a reason.")}
						</Typography>
					</Alert>
					{jobState === "FAILED" && reportButton}
				</Box>
			) : (
				<Box sx={{ p: 3 }}>
					<Typography variant="body1" color="text.secondary">
						No output data available. Please run the pipeline first.
					</Typography>
				</Box>
			)}

			<ReportIssueDialog
				open={reportOpen}
				onClose={() => setReportOpen(false)}
				defaultCategory="Run failed or hung"
			/>
		</>
	);
};

export default OutputPage;

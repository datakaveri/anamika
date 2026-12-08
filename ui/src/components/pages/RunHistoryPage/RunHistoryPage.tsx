import { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
	Alert,
	Box,
	Button,
	CardHeader,
	Chip,
	Dialog,
	DialogActions,
	DialogContent,
	DialogContentText,
	DialogTitle,
	Paper,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteSweepIcon from "@mui/icons-material/DeleteSweep";
import RefreshIcon from "@mui/icons-material/Refresh";
import VisibilityIcon from "@mui/icons-material/Visibility";
import CircularProgress from "@mui/material/CircularProgress";
import { incrementByAmount, resets } from "@/store/counter/counterSlice";
import { clearOutput, setOutputSnapshot } from "@/store/output/outputSlice";
import {
	fetchJobHistory,
	clearJobHistory,
	pollJob,
	setCurrentJob,
} from "@/store/jobs/jobsSlice";
import type { AppDispatch, RootState } from "@/store/store";
import { isTerminalJobState } from "@/types/jobTypes";
import type { JobListEntry } from "@/types/jobTypes";

type RunHistoryItem = {
	id: string;
	ranAt: string;
	flow: string;
	status: string;
	outputSnapshot?: unknown;
	formSnapshot?: unknown;
};

const RUN_HISTORY_KEY = "spider.runHistory";
const HISTORY_OUTPUT_MODE_KEY = "spider.historyOutputMode";
const HISTORY_FORM_SNAPSHOT_KEY = "spider.historyFormSnapshot";

/**
 * The middleware stores timestamps as INTEGER Unix *seconds* (`store.now()` is
 * `int(time.time())`), but `new Date(n)` reads a bare number as milliseconds —
 * which is why every row rendered as 21/01/1970 rather than the actual run date.
 *
 * An ISO string is still parsed directly, so if the wire format ever changes the
 * page degrades to a correct date instead of a confidently wrong one.
 */
const toRunDate = (value: number | string | null | undefined): Date | null => {
	if (value === null || value === undefined || value === "") return null;

	const numeric = typeof value === "number" ? value : Number(value);
	if (Number.isFinite(numeric)) {
		// 1e11 milliseconds is 1973; 1e11 seconds is the year 5138. Anything below
		// the threshold is therefore seconds, and anything above it is already ms.
		const date = new Date(numeric < 1e11 ? numeric * 1000 : numeric);
		return Number.isNaN(date.getTime()) ? null : date;
	}

	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const RunHistoryPage = () => {
	const dispatch = useDispatch<AppDispatch>();
	const [refreshTick, setRefreshTick] = useState(0);
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [clearing, setClearing] = useState(false);
	const [notice, setNotice] = useState<string | null>(null);

	/**
	 * The server's job list is the source of truth.
	 *
	 * This is what makes "submit, close the tab, come back tomorrow" real: a job
	 * that finished while the browser was shut lives here and nowhere else.
	 * localStorage is kept only as a cache of previously-viewed output snapshots,
	 * which the job list does not carry — so a cached entry can still render its
	 * output offline, while the server decides what ran at all.
	 */
	const jobs = useSelector((state: RootState) => state.jobs.history);
	const historyStatus = useSelector((state: RootState) => state.jobs.historyStatus);
	const historyError = useSelector((state: RootState) => state.jobs.historyError);

	useEffect(() => {
		dispatch(fetchJobHistory(50));
	}, [dispatch, refreshTick]);

	const cachedSnapshots = useMemo(() => {
		try {
			const raw = JSON.parse(localStorage.getItem(RUN_HISTORY_KEY) || "[]");
			if (!Array.isArray(raw)) return new Map<string, RunHistoryItem>();
			return new Map(
				(raw as RunHistoryItem[]).map((entry) => [entry.id, entry])
			);
		} catch {
			return new Map<string, RunHistoryItem>();
		}
	}, [refreshTick]);

	/**
	 * Jobs in flight change state on their own. Without this the page shows a
	 * stale RUNNING until someone thinks to click Refresh — and the row people
	 * most want to watch is exactly the one that never updates. Polling stops as
	 * soon as every job is terminal, so an idle history page costs nothing.
	 */
	const hasActiveJob = useMemo(
		() => jobs.some((job) => !isTerminalJobState(job.state)),
		[jobs],
	);

	useEffect(() => {
		if (!hasActiveJob) return;
		const intervalId = setInterval(() => setRefreshTick((v) => v + 1), 10_000);
		return () => clearInterval(intervalId);
	}, [hasActiveJob]);

	const statusChip = (state: JobListEntry["state"]) => {
		const color =
			state === "COMPLETED"
				? "success"
				: state === "FAILED"
					? "error"
					: state === "CANCELLED"
						? "default"
						: "info";
		return <Chip size="small" variant="outlined" color={color} label={state} />;
	};

	const flowLabel = (application: JobListEntry["application"]): string => {
		switch (application) {
			case "dp":
				return "Differential Privacy";
			case "skald_dicom":
				return "DICOM De-identification";
			case "skald_image":
				return "Image De-identification";
			default:
				return "K-Anonymization";
		}
	};

	const handleBack = () => {
		sessionStorage.removeItem(HISTORY_OUTPUT_MODE_KEY);
		sessionStorage.removeItem(HISTORY_FORM_SNAPSHOT_KEY);
		const previousStep = Number(sessionStorage.getItem("spider.historyPreviousStep"));
		if (Number.isFinite(previousStep) && previousStep >= 1 && previousStep <= 11) {
			dispatch(incrementByAmount(previousStep));
			return;
		}
		dispatch(resets());
	};

	/**
	 * Erases the user's history for real: the server's job rows *and* the local
	 * snapshot cache. Previously this dropped only the localStorage cache, so the
	 * table was unchanged afterwards and the button looked broken.
	 *
	 * Jobs still in flight survive by design — the server refuses to delete them,
	 * since a row the scheduler is driving is live state rather than history. The
	 * notice says so explicitly instead of leaving the user to wonder why rows
	 * remain.
	 */
	const handleClearHistory = async () => {
		setClearing(true);
		setNotice(null);
		try {
			const result = await dispatch(clearJobHistory()).unwrap();
			localStorage.removeItem(RUN_HISTORY_KEY);
			setNotice(
				result.remaining > 0
					? `Cleared ${result.deleted} run(s). ${result.remaining} still in progress and kept.`
					: `Cleared ${result.deleted} run(s).`,
			);
		} catch {
			// The thunk already puts the message in historyError, which renders above.
		} finally {
			setClearing(false);
			setConfirmOpen(false);
			setRefreshTick((v) => v + 1);
		}
	};

	const handleViewOutput = (entry: RunHistoryItem) => {
		if (!entry.outputSnapshot) return;
		sessionStorage.setItem(HISTORY_OUTPUT_MODE_KEY, "true");
		if (entry.formSnapshot) {
			sessionStorage.setItem(
				HISTORY_FORM_SNAPSHOT_KEY,
				JSON.stringify(entry.formSnapshot),
			);
		} else {
			sessionStorage.removeItem(HISTORY_FORM_SNAPSHOT_KEY);
		}
		dispatch(setOutputSnapshot(entry.outputSnapshot as any));
		dispatch(incrementByAmount(13));
	};

	/**
	 * Re-attach to a job from the server's list — the way back to a run after a
	 * reload, or one that finished without this browser rendering it.
	 *
	 * Making it the current job is all the Output page needs: it polls that id,
	 * shows the stage timeline while it is in flight, and the poll's `result`
	 * fills the output slice once it completes. History mode is cleared so the
	 * page polls live instead of showing a frozen snapshot.
	 *
	 * The explicit poll matters for a job that is already terminal: the Output
	 * page only polls non-terminal jobs, so without it a finished run would open
	 * onto an empty page.
	 */
	const handleOpenJob = (job: JobListEntry) => {
		sessionStorage.removeItem(HISTORY_OUTPUT_MODE_KEY);
		sessionStorage.removeItem(HISTORY_FORM_SNAPSHOT_KEY);
		dispatch(clearOutput());
		dispatch(setCurrentJob({ jobId: job.job_id, state: job.state }));
		dispatch(pollJob(job.job_id));
		dispatch(incrementByAmount(13));
	};

	return (
		<Box sx={{ p: 3 }}>
			<CardHeader
				title="Run History"
			/>

			<Paper sx={{ p: 3, mb: 2 }}>
				<Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
					<Typography variant="h6">History Entries</Typography>
					<Box sx={{ display: "flex", gap: 1 }}>
						<Button
							variant="outlined"
							startIcon={
								historyStatus === "loading" ? <CircularProgress size={16} /> : <RefreshIcon />
							}
							onClick={() => setRefreshTick((v) => v + 1)}
							disabled={historyStatus === "loading"}
						>
							Refresh
						</Button>
						<Button
							variant="outlined"
							color="error"
							startIcon={clearing ? <CircularProgress size={16} /> : <DeleteSweepIcon />}
							onClick={() => setConfirmOpen(true)}
							disabled={clearing || (jobs.length === 0 && cachedSnapshots.size === 0)}
						>
							Clear History
						</Button>
					</Box>
				</Box>

				{historyError && (
					<Alert severity="error" sx={{ mb: 2 }}>
						{historyError}
					</Alert>
				)}

				{notice && (
					<Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice(null)}>
						{notice}
					</Alert>
				)}

				{historyStatus === "loading" && jobs.length === 0 ? (
					<Alert severity="info">Loading your jobs…</Alert>
				) : jobs.length === 0 ? (
					<Alert severity="info">
						No jobs found yet. Submitted jobs appear here even if you close the tab.
					</Alert>
				) : (
					<Table size="small">
						<TableHead>
							<TableRow>
								<TableCell>Run Date</TableCell>
								<TableCell>Run Time</TableCell>
								<TableCell>Dataset</TableCell>
								<TableCell>Flow</TableCell>
								<TableCell>Status</TableCell>
								<TableCell align="right">Output</TableCell>
							</TableRow>
						</TableHead>
						<TableBody>
							{jobs.map((job) => {
								const runDate = toRunDate(job.finished_at ?? job.created_at);
								// A snapshot exists only for a job whose output this browser
								// has already rendered; anything else has no local copy to show.
								const cached = cachedSnapshots.get(job.job_id);
								return (
									<TableRow key={job.job_id}>
										<TableCell>{runDate ? runDate.toLocaleDateString() : "—"}</TableCell>
										<TableCell>{runDate ? runDate.toLocaleTimeString() : "—"}</TableCell>
										{/* Without this, two runs of the same flow are indistinguishable. */}
										<TableCell>{job.filename || "—"}</TableCell>
										<TableCell>{flowLabel(job.application)}</TableCell>
										<TableCell>{statusChip(job.state)}</TableCell>
										<TableCell align="right">
											{!isTerminalJobState(job.state) ? (
												<Button
													size="small"
													variant="contained"
													startIcon={<VisibilityIcon />}
													onClick={() => handleOpenJob(job)}
												>
													View Progress
												</Button>
											) : cached?.outputSnapshot ? (
												<Button
													size="small"
													variant="outlined"
													onClick={() => handleViewOutput(cached)}
												>
													View Output
												</Button>
											) : (
												// No local snapshot: the job record carries the
												// result (or the failure reason), so fetch it live.
												<Button
													size="small"
													variant="outlined"
													onClick={() => handleOpenJob(job)}
												>
													{job.state === "COMPLETED" ? "View Output" : "View Details"}
												</Button>
											)}
										</TableCell>
									</TableRow>
								);
							})}
						</TableBody>
					</Table>
				)}
			</Paper>

			<Dialog open={confirmOpen} onClose={() => !clearing && setConfirmOpen(false)}>
				<DialogTitle>Clear run history?</DialogTitle>
				<DialogContent>
					<DialogContentText>
						This permanently deletes your finished runs from the server, along with
						their stored output. It cannot be undone. Runs still in progress are kept.
					</DialogContentText>
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setConfirmOpen(false)} disabled={clearing}>
						Cancel
					</Button>
					<Button color="error" variant="contained" onClick={handleClearHistory} disabled={clearing}>
						Delete
					</Button>
				</DialogActions>
			</Dialog>

			<Box className="buttons">
				<Button variant="contained" startIcon={<ArrowBackIcon />} onClick={handleBack}>
					Back
				</Button>
			</Box>
		</Box>
	);
};

export default RunHistoryPage;

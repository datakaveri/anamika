import { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
	Alert,
	Box,
	Button,
	CardHeader,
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
import CircularProgress from "@mui/material/CircularProgress";
import { incrementByAmount, resets } from "@/store/counter/counterSlice";
import { setOutputSnapshot } from "@/store/output/outputSlice";
import { fetchJobHistory } from "@/store/jobs/jobsSlice";
import type { AppDispatch, RootState } from "@/store/store";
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

const RunHistoryPage = () => {
	const dispatch = useDispatch<AppDispatch>();
	const [refreshTick, setRefreshTick] = useState(0);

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

	// Clears the local snapshot cache only. Server-side job history is not the
	// UI's to delete — DELETE /jobs/<id> cancels a job, it does not erase a record.
	const handleClearCache = () => {
		localStorage.removeItem(RUN_HISTORY_KEY);
		setRefreshTick((v) => v + 1);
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
							startIcon={<DeleteSweepIcon />}
							onClick={handleClearCache}
							disabled={cachedSnapshots.size === 0}
						>
							Clear Cache
						</Button>
					</Box>
				</Box>

				{historyError && (
					<Alert severity="error" sx={{ mb: 2 }}>
						{historyError}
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
								<TableCell>Flow</TableCell>
								<TableCell>Status</TableCell>
								<TableCell align="right">Stored Output</TableCell>
							</TableRow>
						</TableHead>
						<TableBody>
							{jobs.map((job) => {
								const ranAt = job.finished_at || job.created_at;
								const runDate = ranAt ? new Date(ranAt) : null;
								// A snapshot exists only for a job whose output this browser
								// has already rendered; anything else has no local copy to show.
								const cached = cachedSnapshots.get(job.job_id);
								return (
									<TableRow key={job.job_id}>
										<TableCell>{runDate ? runDate.toLocaleDateString() : "—"}</TableCell>
										<TableCell>{runDate ? runDate.toLocaleTimeString() : "—"}</TableCell>
										<TableCell>{flowLabel(job.application)}</TableCell>
										<TableCell>{job.state}</TableCell>
										<TableCell align="right">
											<Button
												size="small"
												variant="outlined"
												disabled={!cached?.outputSnapshot}
												onClick={() => cached && handleViewOutput(cached)}
											>
												View Output
											</Button>
										</TableCell>
									</TableRow>
								);
							})}
						</TableBody>
					</Table>
				)}
			</Paper>

			<Box className="buttons">
				<Button variant="contained" startIcon={<ArrowBackIcon />} onClick={handleBack}>
					Back
				</Button>
			</Box>
		</Box>
	);
};

export default RunHistoryPage;

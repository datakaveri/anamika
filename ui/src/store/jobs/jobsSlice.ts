import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { getJobApi, getJobEventsApi, listJobsApi, cancelJobApi, clearJobHistoryApi } from "./thunks/jobsApi";
import { isTerminalJobState } from "@/types/jobTypes";
import { rememberRunId } from "@/utils/runId";
import type {
	JobState,
	JobEvent,
	JobListEntry,
	JobStatusResponse,
	ClearJobHistoryResponse,
} from "@/types/jobTypes";

/** Where the current job id is parked so a reload can pick the run back up. */
export const JOB_ID_KEY = "spider.jobId";

export interface JobsState {
	/** The job this tab submitted, if any. */
	currentJobId: string | null;
	state: JobState | null;
	queuePosition: number | null;
	outputUrl: string | null;
	error: string | null;
	events: JobEvent[];
	submitting: boolean;
	submitError: string | null;
	history: JobListEntry[];
	historyStatus: "idle" | "loading" | "succeeded" | "failed";
	historyError: string | null;
	/**
	 * The user accepted the attestation and asked for the run, on the
	 * attestation step itself. One-shot: the encryption step consumes it to
	 * start immediately instead of asking for a second confirmation.
	 *
	 * It exists so that arriving at the encryption step some OTHER way — the
	 * Settings or Run History pages both restore the step they were opened
	 * from — cannot silently submit a second job.
	 */
	runConsented: boolean;
}

const initialState: JobsState = {
	currentJobId: null,
	state: null,
	queuePosition: null,
	outputUrl: null,
	error: null,
	events: [],
	submitting: false,
	submitError: null,
	history: [],
	historyStatus: "idle",
	historyError: null,
	runConsented: false,
};

export const pollJob = createAsyncThunk<JobStatusResponse, string>(
	"jobs/poll",
	async (jobId, { rejectWithValue }) => {
		try {
			return await getJobApi(jobId);
		} catch (e) {
			return rejectWithValue(e instanceof Error ? e.message : "Failed to fetch job status");
		}
	}
);

export const fetchJobEvents = createAsyncThunk<JobEvent[], string>(
	"jobs/events",
	async (jobId, { rejectWithValue }) => {
		try {
			return (await getJobEventsApi(jobId)).events ?? [];
		} catch (e) {
			return rejectWithValue(e instanceof Error ? e.message : "Failed to fetch job events");
		}
	}
);

export const fetchJobHistory = createAsyncThunk<JobListEntry[], number | undefined>(
	"jobs/history",
	async (limit, { rejectWithValue }) => {
		try {
			return (await listJobsApi(limit ?? 50)).jobs ?? [];
		} catch (e) {
			return rejectWithValue(e instanceof Error ? e.message : "Failed to fetch job history");
		}
	}
);

export const clearJobHistory = createAsyncThunk<ClearJobHistoryResponse, void>(
	"jobs/clearHistory",
	async (_, { rejectWithValue }) => {
		try {
			return await clearJobHistoryApi();
		} catch (e) {
			return rejectWithValue(e instanceof Error ? e.message : "Failed to clear job history");
		}
	}
);

export const cancelJob = createAsyncThunk<string, string>(
	"jobs/cancel",
	async (jobId, { rejectWithValue }) => {
		try {
			await cancelJobApi(jobId);
			return jobId;
		} catch (e) {
			return rejectWithValue(e instanceof Error ? e.message : "Failed to cancel job");
		}
	}
);

export const jobsSlice = createSlice({
	name: "jobs",
	initialState,
	reducers: {
		setSubmitting(state, action: PayloadAction<boolean>) {
			state.submitting = action.payload;
			if (action.payload) state.submitError = null;
		},
		setSubmitError(state, action: PayloadAction<string | null>) {
			state.submitError = action.payload;
			state.submitting = false;
		},
		setCurrentJob(
			state,
			action: PayloadAction<{ jobId: string; state: JobState }>
		) {
			state.currentJobId = action.payload.jobId;
			state.state = action.payload.state;
			state.queuePosition = null;
			state.outputUrl = null;
			state.error = null;
			state.events = [];
			state.submitting = false;
			state.submitError = null;
			sessionStorage.setItem(JOB_ID_KEY, action.payload.jobId);
			// One pointer every reader can rely on, written by every submit path.
			rememberRunId(action.payload.jobId);
		},
		clearCurrentJob(state) {
			state.currentJobId = null;
			state.state = null;
			state.queuePosition = null;
			state.outputUrl = null;
			state.error = null;
			state.events = [];
			sessionStorage.removeItem(JOB_ID_KEY);
		},
		setRunConsented(state, action: PayloadAction<boolean>) {
			state.runConsented = action.payload;
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(pollJob.fulfilled, (state, action) => {
				state.state = action.payload.state;
				state.queuePosition = action.payload.queue_position ?? null;
				state.outputUrl = action.payload.output_url ?? null;
				// A FAILED job carries its reason here; anything else clears it.
				state.error = action.payload.error ?? null;
			})
			.addCase(pollJob.rejected, (state, action) => {
				// Deliberately not setting `state` to FAILED: a dropped poll is a
				// network problem, not a job outcome. Marking the job failed here
				// would strand a job that is still running perfectly well.
				state.error = (action.payload as string) || action.error.message || null;
			})
			.addCase(fetchJobEvents.fulfilled, (state, action) => {
				state.events = action.payload;
			})
			.addCase(fetchJobHistory.pending, (state) => {
				state.historyStatus = "loading";
				state.historyError = null;
			})
			.addCase(fetchJobHistory.fulfilled, (state, action) => {
				state.historyStatus = "succeeded";
				state.history = action.payload;
			})
			.addCase(fetchJobHistory.rejected, (state, action) => {
				state.historyStatus = "failed";
				state.historyError =
					(action.payload as string) || action.error.message || "Failed to fetch job history";
			})
			.addCase(clearJobHistory.pending, (state) => {
				state.historyStatus = "loading";
				state.historyError = null;
			})
			.addCase(clearJobHistory.fulfilled, (state) => {
				// Deliberately does not blank `history` here: in-flight jobs are
				// kept server-side, so the page refetches to show what survived
				// rather than flashing an empty table that is not the truth.
				state.historyStatus = "idle";
			})
			.addCase(clearJobHistory.rejected, (state, action) => {
				state.historyStatus = "failed";
				state.historyError =
					(action.payload as string) || action.error.message || "Failed to clear job history";
			})
			.addCase(cancelJob.fulfilled, (state) => {
				state.state = "CANCELLED";
				state.queuePosition = null;
			});
	},
});

export const {
	setSubmitting,
	setSubmitError,
	setCurrentJob,
	clearCurrentJob,
	setRunConsented,
} = jobsSlice.actions;

export const selectJobIsTerminal = (state: { jobs: JobsState }) =>
	isTerminalJobState(state.jobs.state);

export const selectRunConsented = (state: { jobs: JobsState }) =>
	state.jobs.runConsented;

export default jobsSlice.reducer;

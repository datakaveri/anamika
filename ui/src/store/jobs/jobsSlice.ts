import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { getJobApi, getJobEventsApi, listJobsApi, cancelJobApi } from "./thunks/jobsApi";
import { isTerminalJobState } from "@/types/jobTypes";
import type {
	JobState,
	JobEvent,
	JobListEntry,
	JobStatusResponse,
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
	/**
	 * Non-null while the page is holding the key open for a cold fleet, carrying
	 * the job state it is waiting through. The tab must stay open for this, so
	 * the UI needs to say so rather than look idle.
	 */
	coldStartState: JobState | null;
	history: JobListEntry[];
	historyStatus: "idle" | "loading" | "succeeded" | "failed";
	historyError: string | null;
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
	coldStartState: null,
	history: [],
	historyStatus: "idle",
	historyError: null,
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
		setColdStartStatus(state, action: PayloadAction<JobState | null>) {
			state.coldStartState = action.payload;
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
	setColdStartStatus,
} = jobsSlice.actions;

export const selectJobIsTerminal = (state: { jobs: JobsState }) =>
	isTerminalJobState(state.jobs.state);

export default jobsSlice.reducer;

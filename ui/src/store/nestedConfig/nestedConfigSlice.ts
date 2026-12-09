import { createAsyncThunk, createSlice, PayloadAction } from "@reduxjs/toolkit";
import type { RootState } from "../store";
import { nested_suggest } from "@/environments/environments";
import { buildNestedSample } from "@/utils/nestedJson";
import {
	nestedInventoryApi,
	pollNestedJobApi,
	startNestedSuggestApi,
	toNestedError,
} from "./nestedSuggestApi";
import type {
	NestedInventoryResult,
	NestedInventoryRow,
	NestedJobStatus,
	NestedSuggestError,
	NestedSuggestResult,
} from "@/types/nestedConfigTypes";

/**
 * State for the nested JSON config suggestion.
 *
 * In the store rather than in the component because a run takes minutes: a
 * user who steps back to check their data should come back to the run still
 * going, or to its result — not to a fresh screen and a second run queued
 * behind the first on a CPU that can only do one.
 *
 * `datasetKey` ties everything here to one file, so a result can never be shown
 * for, or submitted with, a different dataset than the one it was made from.
 */
type Status = "idle" | "pending" | "succeeded" | "failed";

export interface NestedConfigState {
	datasetKey: string | null;
	inventoryStatus: Status;
	inventory: NestedInventoryRow[] | null;
	inventoryError: NestedSuggestError | null;
	suggestStatus: Status;
	/** Epoch ms the current run started, for the elapsed-time display. */
	suggestStartedAt: number | null;
	result: NestedSuggestResult | null;
	suggestError: NestedSuggestError | null;
	/** Set when what was sent is only the first records of the file. */
	sampledRecords: number | null;
	/**
	 * Limits as the LLM service reports them. Null fields mean a service that
	 * predates batching, where nested_suggest.maxPaths is the only limit.
	 */
	limits: { maxPathsPerBatch: number | null; maxTotalPaths: number | null; batches: number | null };
	/** A batched run being polled; null for a synchronous one. */
	job: { id: string; status: NestedJobStatus["status"]; batches: number | null; batchesDone: number } | null;
}

const initialState: NestedConfigState = {
	datasetKey: null,
	inventoryStatus: "idle",
	inventory: null,
	inventoryError: null,
	suggestStatus: "idle",
	suggestStartedAt: null,
	result: null,
	suggestError: null,
	sampledRecords: null,
	limits: { maxPathsPerBatch: null, maxTotalPaths: null, batches: null },
	job: null,
};

export const nestedDatasetKey = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;

interface RunArgs {
	file: File;
	datasetName: string;
	/** Poll interval for a batched run. Only tests pass it. */
	pollMs?: number;
}

export const runNestedInventory = createAsyncThunk<
	{ inventory: NestedInventoryRow[]; sampledRecords: number | null; limits: NestedConfigState["limits"] },
	RunArgs,
	{ rejectValue: NestedSuggestError }
>("nestedConfig/inventory", async ({ file, datasetName }, { rejectWithValue }) => {
	try {
		const sample = await buildNestedSample(
			file,
			nested_suggest.sampleBytes,
			nested_suggest.sampleRecords
		);
		const res: NestedInventoryResult = await nestedInventoryApi(sample.file, datasetName);
		return {
			inventory: res.inventory ?? [],
			sampledRecords: sample.sampled ? sample.records : null,
			limits: {
				maxPathsPerBatch: res.max_paths_per_batch ?? null,
				maxTotalPaths: res.max_total_paths ?? null,
				batches: res.batches ?? null,
			},
		};
	} catch (e) {
		return rejectWithValue(toNestedError(e));
	}
}, {
	// StrictMode runs the mount effect twice off one render; both saw "idle".
	condition: ({ file }, { getState }) => {
		const s = (getState() as RootState).nestedConfig;
		return !(s.datasetKey === nestedDatasetKey(file) && s.inventoryStatus === "pending");
	},
});

/** How often a batched run is polled, and how long before giving up on it. */
const POLL_MS = 3_000;
const POLL_DEADLINE_MS = 45 * 60 * 1000;
/** Consecutive failed polls tolerated before the run is reported lost. */
const POLL_MAX_MISSES = 6;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const runNestedSuggest = createAsyncThunk<
	NestedSuggestResult,
	RunArgs,
	{ rejectValue: NestedSuggestError }
>(
	"nestedConfig/suggest",
	async ({ file, datasetName, pollMs = POLL_MS }, { rejectWithValue, dispatch, getState }) => {
		try {
			const sample = await buildNestedSample(
				file,
				nested_suggest.sampleBytes,
				nested_suggest.sampleRecords
			);
			const started = await startNestedSuggestApi(sample.file, datasetName);
			if (started.kind === "result") return started.result;

			// A batched run: poll until it ends. Lives in the thunk, not the
			// component, so leaving the step does not abandon a ten-minute run.
			const key = nestedDatasetKey(file);
			let job = started.job;
			dispatch(nestedJobProgress({ key, job }));
			const deadline = Date.now() + POLL_DEADLINE_MS;
			let misses = 0;
			while (job.status !== "succeeded" && job.status !== "failed") {
				if (Date.now() > deadline) {
					return rejectWithValue({
						status: null,
						title: "Timed Out",
						description: "The suggestion did not finish in time. Start it again.",
					});
				}
				// The user picked another file: this result can never be shown.
				if ((getState() as RootState).nestedConfig.datasetKey !== key) {
					return rejectWithValue({ status: null, title: "Cancelled", description: "" });
				}
				await sleep(pollMs);
				try {
					job = await pollNestedJobApi(job.job_id);
					misses = 0;
					dispatch(nestedJobProgress({ key, job }));
				} catch (e) {
					const err = toNestedError(e);
					// 404 is final: the job expired or the middleware restarted.
					if (err.status === 404 || ++misses >= POLL_MAX_MISSES) return rejectWithValue(err);
				}
			}
			if (job.status === "failed" || !job.result) {
				return rejectWithValue({
					status: null,
					title: job.error?.title ?? "Error",
					description: job.error?.description ?? "The suggestion failed. Try again.",
				});
			}
			return job.result;
		} catch (e) {
			return rejectWithValue(toNestedError(e));
		}
	},
	{
		// A second click must not queue a second multi-minute run behind the first.
		condition: (_, { getState }) =>
			(getState() as RootState).nestedConfig.suggestStatus !== "pending",
	}
);

const keyOf = (file: File) => nestedDatasetKey(file);

export const nestedConfigSlice = createSlice({
	name: "nestedConfig",
	initialState,
	reducers: {
		resetNestedConfig: () => initialState,
		nestedJobProgress: (state, action: PayloadAction<{ key: string; job: NestedJobStatus }>) => {
			if (state.datasetKey !== action.payload.key) return;
			const { job } = action.payload;
			state.job = {
				id: job.job_id,
				status: job.status,
				batches: job.batches ?? state.job?.batches ?? null,
				batchesDone: job.batches_done ?? 0,
			};
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(runNestedInventory.pending, (state, action) => {
				const key = keyOf(action.meta.arg.file);
				if (state.datasetKey !== key) Object.assign(state, initialState, { datasetKey: key });
				state.inventoryStatus = "pending";
				state.inventoryError = null;
			})
			.addCase(runNestedInventory.fulfilled, (state, action) => {
				if (state.datasetKey !== keyOf(action.meta.arg.file)) return;
				state.inventoryStatus = "succeeded";
				state.inventory = action.payload.inventory;
				state.sampledRecords = action.payload.sampledRecords;
				state.limits = action.payload.limits;
			})
			.addCase(runNestedInventory.rejected, (state, action) => {
				if (state.datasetKey !== keyOf(action.meta.arg.file)) return;
				state.inventoryStatus = "failed";
				state.inventoryError = action.payload ?? toNestedError(action.error);
			})
			.addCase(runNestedSuggest.pending, (state, action) => {
				const key = keyOf(action.meta.arg.file);
				if (state.datasetKey !== key) Object.assign(state, initialState, { datasetKey: key });
				state.suggestStatus = "pending";
				state.suggestStartedAt = Date.now();
				state.suggestError = null;
				state.result = null;
				state.job = null;
			})
			.addCase(runNestedSuggest.fulfilled, (state, action) => {
				// The user may have picked another file while this ran.
				if (state.datasetKey !== keyOf(action.meta.arg.file)) return;
				state.suggestStatus = "succeeded";
				state.result = action.payload;
				state.inventory = action.payload.inventory ?? state.inventory;
			})
			.addCase(runNestedSuggest.rejected, (state, action) => {
				if (state.datasetKey !== keyOf(action.meta.arg.file)) return;
				state.suggestStatus = "failed";
				state.suggestError = action.payload ?? toNestedError(action.error);
			});
	},
});

export const { resetNestedConfig, nestedJobProgress } = nestedConfigSlice.actions;

export const selectNestedConfig = (state: RootState) => state.nestedConfig;

export default nestedConfigSlice.reducer;

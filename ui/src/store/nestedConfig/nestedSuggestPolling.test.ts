import { describe, it, expect, mock, beforeEach } from "bun:test";
import { configureStore } from "@reduxjs/toolkit";
import type { NestedJobStatus, NestedSuggestResult } from "@/types/nestedConfigTypes";

// The API module only — the slice's own logic (polling, progress, the stale
// dataset guard) is what is under test.
let startReply: unknown;
let polls: Array<NestedJobStatus | Error>;
let pollCalls = 0;

mock.module("./nestedSuggestApi", () => {
	const real = require("./nestedSuggestApi.ts");
	return {
		...real,
		nestedInventoryApi: async () => ({ inventory: [] }),
		startNestedSuggestApi: async () => startReply,
		pollNestedJobApi: async () => {
			pollCalls++;
			const next = polls.shift();
			if (next instanceof Error) throw next;
			return next;
		},
	};
});

const { default: reducer, runNestedSuggest } = await import("./nestedConfigSlice");

const result: NestedSuggestResult = {
	config: { data_type: "complaints" },
	review: [],
	flags: [],
	warnings: [],
	inventory: [],
	batches: 3,
};
const makeStore = () => configureStore({ reducer: { nestedConfig: reducer } });
const file = new File(["[]"], "complaints.json", { lastModified: 1 });
const run = (store: ReturnType<typeof makeStore>) =>
	store.dispatch(runNestedSuggest({ file, datasetName: "complaints", pollMs: 1 }) as never);

const job = (status: NestedJobStatus["status"], done = 0, extra: Partial<NestedJobStatus> = {}) => ({
	job_id: "j1",
	status,
	batches: 3,
	batches_done: done,
	...extra,
});

beforeEach(() => {
	polls = [];
	pollCalls = 0;
});

describe("runNestedSuggest", () => {
	it("takes a synchronous 200 as the result (a service without batching)", async () => {
		startReply = { kind: "result", result };
		const store = makeStore();
		await run(store);
		expect(store.getState().nestedConfig.result).toEqual(result);
		expect(pollCalls).toBe(0);
	});

	it("polls a batched run to its result, tracking batch progress", async () => {
		startReply = { kind: "job", job: job("queued") };
		polls = [job("running", 1), job("running", 2), job("succeeded", 3, { result })];
		const store = makeStore();
		await run(store);
		const s = store.getState().nestedConfig;
		expect(s.suggestStatus).toBe("succeeded");
		expect(s.result).toEqual(result);
		expect(s.job).toEqual({ id: "j1", status: "succeeded", batches: 3, batchesDone: 3 });
	});

	it("shows the service's own message when a batch fails", async () => {
		startReply = { kind: "job", job: job("running") };
		polls = [
			job("failed", 1, {
				error: { title: "Error", description: "The analysis model did not return a usable config." },
			}),
		];
		const store = makeStore();
		await run(store);
		const s = store.getState().nestedConfig;
		expect(s.suggestStatus).toBe("failed");
		expect(s.suggestError?.description).toBe("The analysis model did not return a usable config.");
	});

	it("rides out a few failed polls", async () => {
		startReply = { kind: "job", job: job("running") };
		polls = [new Error("network"), new Error("network"), job("succeeded", 3, { result })];
		const store = makeStore();
		await run(store);
		expect(store.getState().nestedConfig.suggestStatus).toBe("succeeded");
	});

	it("gives up at once on a 404: the job is gone", async () => {
		startReply = { kind: "job", job: job("running") };
		const gone = Object.assign(new Error("gone"), {
			isAxiosError: true,
			response: { status: 404, data: { title: "Not Found", description: "That suggestion was not found." } },
		});
		polls = [gone, job("succeeded", 3, { result })];
		const store = makeStore();
		await run(store);
		const s = store.getState().nestedConfig;
		expect(s.suggestStatus).toBe("failed");
		expect(s.suggestError?.status).toBe(404);
		expect(pollCalls).toBe(1);
	});
});

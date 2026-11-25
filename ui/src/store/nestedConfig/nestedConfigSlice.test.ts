import { describe, it, expect } from "bun:test";
import reducer, { nestedDatasetKey, runNestedSuggest } from "./nestedConfigSlice";
import { toNestedError } from "./nestedSuggestApi";

// Plain objects, not `new AxiosError`: other suites mock the axios module, and
// its named exports are missing from the whole run when they do.
const axiosErr = (status: number | undefined, data?: unknown, code?: string) => ({
	isAxiosError: true as const,
	code,
	response: status === undefined ? undefined : { status, data },
});

describe("toNestedError", () => {
	it("passes the service's user-facing description through unchanged", () => {
		const e = toNestedError(
			axiosErr(400, { title: "Bad Request", description: "412 leaf paths exceeds the limit of 40" })
		);
		expect(e).toEqual({
			status: 400,
			title: "Bad Request",
			description: "412 leaf paths exceeds the limit of 40",
		});
	});

	it("reads the middleware's older {error, message} shape", () => {
		expect(toNestedError(axiosErr(413, { error: "FILE_TOO_LARGE", message: "Too big" })).description).toBe(
			"Too big"
		);
	});

	it("explains a middleware that has no such route", () => {
		expect(toNestedError(axiosErr(404, "<html>")).description).toContain("not enabled");
	});

	it("names a client-side timeout as one", () => {
		expect(toNestedError(axiosErr(undefined, undefined, "ECONNABORTED")).title).toBe("Timed Out");
	});
});

describe("nestedConfig reducer", () => {
	const a = new File(["[]"], "a.json", { lastModified: 1 });
	const b = new File(["[{}]"], "b.json", { lastModified: 2 });
	const arg = (file: File) => ({ file, datasetName: "d" });

	it("drops a result that finishes after the user switched files", () => {
		let s = reducer(undefined, runNestedSuggest.pending("r1", arg(a)));
		// User picks b and starts its run; a's run then completes.
		s = reducer(s, runNestedSuggest.pending("r2", arg(b)));
		s = reducer(
			s,
			runNestedSuggest.fulfilled(
				{ config: { data_type: "a" }, review: [], flags: [], warnings: [], inventory: [] },
				"r1",
				arg(a)
			)
		);
		expect(s.datasetKey).toBe(nestedDatasetKey(b));
		expect(s.result).toBeNull();
		expect(s.suggestStatus).toBe("pending");
	});

	it("keeps the result for the file it was made from", () => {
		let s = reducer(undefined, runNestedSuggest.pending("r1", arg(a)));
		s = reducer(
			s,
			runNestedSuggest.fulfilled(
				{ config: { data_type: "a" }, review: [], flags: [], warnings: [], inventory: [] },
				"r1",
				arg(a)
			)
		);
		expect(s.result?.config.data_type).toBe("a");
		expect(s.suggestStatus).toBe("succeeded");
	});
});

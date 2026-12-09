import { describe, expect, test } from "bun:test";
import { aoSteps, aoTimelineEvents, noteState } from "./aoTimeline";

const seen = { CREATED: "2026-12-07T00:00:00Z", KEY_STORED: "2026-12-07T00:00:02Z", PLANNING: "2026-12-07T00:00:05Z" };

describe("aoTimeline", () => {
	test("a running job reaches every box up to RUNNING, with the times it has", () => {
		expect(aoTimelineEvents("RUNNING", seen)).toEqual([
			{ state: "CREATED", at: seen.CREATED }, { state: "KEY_STORED", at: seen.KEY_STORED },
			{ state: "PLANNING", at: seen.PLANNING }, { state: "RUNNING", at: "" },
		]);
	});
	test("opened later: passed states are reached without a time", () => {
		const ev = aoTimelineEvents("SUCCEEDED", { SUCCEEDED: "2026-12-07T00:03:00Z" });
		expect(ev.map((e) => e.state)).toEqual(["CREATED", "KEY_STORED", "PLANNING", "RUNNING", "SUCCEEDED"]);
		expect(ev.filter((e) => e.at).map((e) => e.state)).toEqual(["SUCCEEDED"]);
	});
	test("a failed job reaches only what was seen, then FAILED", () => {
		expect(aoTimelineEvents("FAILED", { ...seen, FAILED: "x" }).map((e) => e.state)).toEqual(["CREATED", "KEY_STORED", "PLANNING", "FAILED"]);
	});
	test("the approval box appears only for a job that stopped there", () => {
		expect(aoSteps(seen, "RUNNING")).not.toContain("AWAITING_APPROVAL");
		expect(aoSteps(seen, "AWAITING_APPROVAL")).toContain("AWAITING_APPROVAL");
		expect(aoSteps({ ...seen, AWAITING_APPROVAL: "t" }, "SUCCEEDED")).toContain("AWAITING_APPROVAL");
	});
	test("noteState keeps the first time and the same object when unchanged", () => {
		const a = noteState(seen, "RUNNING", "t1");
		expect(a.RUNNING).toBe("t1");
		expect(noteState(a, "RUNNING", "t2")).toBe(a);
	});
});

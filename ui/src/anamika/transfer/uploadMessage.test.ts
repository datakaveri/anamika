import { describe, expect, test } from "bun:test";
import { uploadStartMessage } from "./uploadMessage";

describe("uploadStartMessage", () => {
	test("drops the callbacks jobFlow passes along, so the message survives structured clone", () => {
		const args: any = {
			input: { kind: "rows", sourceFormat: "csv", tables: [{ name: "t", blob: new Blob(["a,b\n1,2\n"]) }] },
			plan: { kind: "rows", sourceFormat: "csv", partCount: 1, byteSize: 8 },
			manifest: { job_id: "j1" },
			keys: { input: "k1", manifest: "k2" },
			uploadUrl: "https://example.blob.core.windows.net/c?sig=x",
			progress: { "part-0": { name: "part-0", committed: false } },
			onObject: (p: unknown) => p,
		};
		const m = uploadStartMessage(args);
		expect(() => structuredClone(args)).toThrow();
		expect(() => structuredClone(m)).not.toThrow();
		expect(Object.keys(m).sort()).toEqual(["input", "keys", "manifest", "plan", "progress", "type", "uploadUrl"]);
		expect(m.type).toBe("start");
	});
});

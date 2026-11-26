import { describe, expect, test } from "bun:test";
import { makeAoOutputSource } from "./aoOutputSource";

const secrets: any = { jobId: "job-abc123", manifest: { source_format: "xlsx" }, keys: {} };
const result = (over: any = {}) => ({ filename: "anonymised.xlsx", blob: new Blob(["x"]), partCount: 1, failures: [], stats: { k: 5 }, ...over });

describe("AO output source", () => {
	test("one transfer serves the preview, the Save button and the viewer", async () => {
		let downloads = 0, links = 0;
		const src = makeAoOutputSource({
			ao: { download: async () => { links++; return { download_url: "https://a/c/staging/job-abc123/apply?sig=1", expires_at: "" }; } },
			secrets, layout: "single",
			download: async (r, onProgress) => { downloads++; expect(r).toMatchObject({ jobId: "job-abc123", layout: "single", manifest: { source_format: "xlsx" } }); onProgress?.(1, 1); return result() as any; },
		});
		const [a, b] = await Promise.all([src.load(), src.load()]);
		await src.load();
		expect(a).toBe(b);
		expect(downloads).toBe(1);
		expect(links).toBe(1);
		expect(a.filename).toBe("anonymised.xlsx");
	});
	test("a failure is reported and not cached, so Retry fetches again", async () => {
		let n = 0;
		const src = makeAoOutputSource({
			ao: { download: async () => ({ download_url: "u", expires_at: "" }) }, secrets, layout: "zip",
			download: async () => { if (n++ === 0) throw new Error("link expired"); return result() as any; },
		});
		await expect(src.load()).rejects.toThrow("link expired");
		expect((await src.load()).filename).toBe("anonymised.xlsx");
	});
	test("no output (every file failed) is an error carrying the result to the page first", async () => {
		let seen: any;
		const src = makeAoOutputSource({
			ao: { download: async () => ({ download_url: "u", expires_at: "" }) }, secrets, layout: "zip",
			download: async () => result({ blob: null, failures: [{ path: "a.dcm", error_code: "INVALID_INPUT" }] }) as any,
			onResult: (r) => { seen = r; },
		});
		await expect(src.load()).rejects.toThrow("no output");
		expect(seen.failures).toHaveLength(1); // the page can still list which files failed
	});
});

import { describe, it, expect } from "bun:test";
import { blobFolderName, blobInputUrlProblem } from "./blobFolderUrl";

const BASE = "https://anondata2.blob.core.windows.net/encrypted-data";

describe("blobFolderName", () => {
	it("takes the last folder segment", () => {
		expect(blobFolderName(`${BASE}/scans/2025/`)).toBe("2025");
		expect(blobFolderName(`${BASE}/ct%20scans/?sv=1&sig=x`)).toBe("ct scans");
	});

	it("is empty for a bare container or a bad URL", () => {
		expect(blobFolderName("https://a.blob.core.windows.net/data/")).toBe("");
		expect(blobFolderName("not a url")).toBe("");
	});
});

describe("blobInputUrlProblem", () => {
	it("accepts a folder URL with no SAS (enclave identity reads it)", () => {
		expect(blobInputUrlProblem(`${BASE}/scans/`, true)).toBeNull();
	});

	it("needs the trailing slash for a folder", () => {
		expect(blobInputUrlProblem(`${BASE}/scans`, true)).toMatch(/ends with \//);
	});

	it("refuses a bare container as a folder", () => {
		expect(blobInputUrlProblem("https://a.blob.core.windows.net/data/", true)).toMatch(/not the container alone/);
	});

	it("catches a SAS that cannot list", () => {
		expect(blobInputUrlProblem(`${BASE}/scans/?sv=1&sr=b&sp=r&sig=x`, true)).toMatch(/single blob/);
		expect(blobInputUrlProblem(`${BASE}/scans/?sv=1&sr=c&sp=r&sig=x`, true)).toMatch(/sp=rl/);
		expect(blobInputUrlProblem(`${BASE}/scans/?sv=1&ss=b&srt=o&sp=rl&sig=x`, true)).toMatch(/srt/);
		expect(blobInputUrlProblem(`${BASE}/scans/?sv=1&sr=c&sp=rl&sig=x`, true)).toBeNull();
	});

	it("flags a folder URL given as a single file", () => {
		expect(blobInputUrlProblem(`${BASE}/scans/`, false)).toMatch(/A folder/);
		expect(blobInputUrlProblem(`${BASE}/synthetic_profiles.csv.enc`, false)).toBeNull();
	});
});

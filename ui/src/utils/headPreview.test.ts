import { describe, it, expect } from "bun:test";
import { buildCsvScanSample } from "./headPreview";

/** A CSV of `rows` data rows, each padded to a predictable width. */
function makeCsv(rows: number, pad = 40): string {
	const header = "id,name,city,value\n";
	const body = Array.from({ length: rows }, (_, i) =>
		`${i},name-${i.toString().padEnd(pad, "x")},pune,${i}\n`
	).join("");
	return header + body;
}

const asFile = (text: string) => new File([text], "data.csv", { type: "text/csv" });
const byteLength = (text: string) => new TextEncoder().encode(text).length;

const PROBE = 4 * 1024;

describe("buildCsvScanSample", () => {
	it("sends a file that already fits untouched", async () => {
		const file = asFile(makeCsv(50));
		const sample = await buildCsvScanSample(file, 10 * 1024 * 1024, 1000, PROBE);

		expect(sample.sampled).toBe(false);
		expect(sample.file).toBe(file);
	});

	it("never exceeds the byte cap when the byte cap binds", async () => {
		const csv = makeCsv(20_000);
		const maxBytes = 64 * 1024;
		// maxRows far above what maxBytes can hold, so maxBytes is the binding cap.
		const sample = await buildCsvScanSample(asFile(csv), maxBytes, 1_000_000, PROBE);

		expect(sample.sampled).toBe(true);
		expect(sample.file.size).toBeLessThanOrEqual(maxBytes);
	});

	it("applies maxRows even when the file already fits under maxBytes", async () => {
		// The row cap is unconditional: a small file still gets cut down to keep
		// every scan's payload small and fast, not just oversized ones.
		const file = asFile(makeCsv(20_000));
		const sample = await buildCsvScanSample(file, 8 * 1024 * 1024, 10, PROBE);

		expect(sample.sampled).toBe(true);
		expect(sample.sampledRows).toBeLessThanOrEqual(11);
	});

	it("cuts to roughly maxRows when the row cap binds", async () => {
		const maxBytes = 256 * 1024;
		// Over maxBytes so it is sampled, but maxRows asks for far less than the
		// byte budget allows — so rows are what bind.
		const sample = await buildCsvScanSample(asFile(makeCsv(20_000)), maxBytes, 500, PROBE);

		expect(sample.sampled).toBe(true);
		// Advisory cap, sized from a probe estimate: allow a little slack either way.
		expect(sample.sampledRows).toBeGreaterThan(400);
		expect(sample.sampledRows).toBeLessThan(600);
		// Comfortably under the byte cap, i.e. rows bound first rather than bytes.
		expect(sample.file.size).toBeLessThan(maxBytes / 2);
	});

	it("keeps the header and emits only whole rows", async () => {
		const csv = makeCsv(20_000);
		const sample = await buildCsvScanSample(asFile(csv), 64 * 1024, 1_000_000, PROBE);
		const text = await sample.file.text();

		expect(text.startsWith("id,name,city,value\n")).toBe(true);
		// Every line has all four fields: no partial trailing record survived.
		const lines = text.split("\n").filter(Boolean);
		expect(lines.every((l) => l.split(",").length === 4)).toBe(true);
		expect(sample.sampledRows).toBe(lines.length - 1);
	});

	it("estimates the source row count", async () => {
		const sample = await buildCsvScanSample(asFile(makeCsv(20_000)), 64 * 1024, 1_000_000, PROBE);

		expect(sample.estimatedTotalRows).toBeGreaterThan(16_000);
		expect(sample.estimatedTotalRows).toBeLessThan(24_000);
	});

	it("does not split a multi-byte character across the cut", async () => {
		const header = "id,city\n";
		const body = Array.from({ length: 5000 }, (_, i) => `${i},पुणे-नागपुर-मुंबई\n`).join("");
		const file = asFile(header + body);
		const sample = await buildCsvScanSample(file, 16 * 1024, 1_000_000, PROBE);
		const text = await sample.file.text();

		expect(text).not.toContain("�");
		expect(byteLength(text)).toBeLessThanOrEqual(16 * 1024);
	});
});

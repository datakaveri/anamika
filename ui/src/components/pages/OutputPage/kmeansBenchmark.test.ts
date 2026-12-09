import { describe, it, expect } from "bun:test";
import {
	BENCHMARK_EPSILONS,
	BENCHMARK_METHODS,
	PUBLISHED_WCSS,
	applyOverrides,
	bestMethodAt,
	cellKey,
	nonPrivateKey,
	type BenchmarkRow,
} from "./kmeansBenchmark";

const find = (K: number, N: number, d: 2 | 3): BenchmarkRow => {
	const row = PUBLISHED_WCSS.find((r) => r.K === K && r.N === N && r.d === d);
	if (!row) throw new Error(`no published row for K=${K} N=${N} d=${d}`);
	return row;
};

describe("PUBLISHED_WCSS", () => {
	// The table is transcribed from a paper by hand, so its shape is worth
	// asserting: a dropped or duplicated value would otherwise silently shift a
	// whole row against the epsilon columns.
	it("covers every (K, N, d) configuration exactly once", () => {
		const keys = PUBLISHED_WCSS.map((r) => `${r.K}:${r.N}:${r.d}`);
		expect(new Set(keys).size).toBe(keys.length);
		expect(PUBLISHED_WCSS).toHaveLength(18);
	});

	it("has one value per epsilon for every method", () => {
		for (const row of PUBLISHED_WCSS) {
			for (const method of BENCHMARK_METHODS) {
				expect(row.wcss[method]).toHaveLength(BENCHMARK_EPSILONS.length);
				for (const value of row.wcss[method]) {
					expect(Number.isFinite(value)).toBe(true);
					expect(value).toBeGreaterThan(0);
				}
			}
			expect(row.nonPrivate).toBeGreaterThan(0);
		}
	});

	// What the dialog actually claims, asserted so the copy cannot drift from the
	// data it sits next to. RUGNIK is NOT lowest everywhere — EUGkM edges it in 8
	// of 108 columns — and an earlier version of the copy overclaimed exactly
	// that. These three properties are the true ones.
	it("beats both open-source libraries in every single column", () => {
		for (const row of PUBLISHED_WCSS) {
			BENCHMARK_EPSILONS.forEach((_, index) => {
				expect(row.wcss.RUGNIK[index]).toBeLessThan(row.wcss.IBM[index]);
				expect(row.wcss.RUGNIK[index]).toBeLessThan(row.wcss.GCC[index]);
			});
		}
	});

	it("beats EUGkM at the tightest budget in every configuration", () => {
		for (const row of PUBLISHED_WCSS) {
			// Index 0 is epsilon = 0.1, the high-privacy regime the paper's
			// argument turns on: EUGkM ignores K and degenerates there.
			const ratio = row.wcss.EUGkM[0] / row.wcss.RUGNIK[0];
			expect(ratio).toBeGreaterThan(1);
			expect(ratio).toBeLessThan(6);
		}
	});

	it("is lowest in all but a handful of columns, and never by much when not", () => {
		let lowest = 0;
		let total = 0;
		for (const row of PUBLISHED_WCSS) {
			BENCHMARK_EPSILONS.forEach((_, index) => {
				total += 1;
				if (bestMethodAt(row, index) === "RUGNIK") {
					lowest += 1;
					return;
				}
				// Where it loses, the shortfall stays small — a transcription slip
				// that turned a win into a rout would fail here.
				const shortfall =
					(row.wcss.RUGNIK[index] - row.wcss.EUGkM[index]) / row.wcss.EUGkM[index];
				expect(shortfall).toBeLessThan(0.03);
			});
		}
		expect(total).toBe(108);
		expect(lowest).toBe(100);
	});

	// No private mechanism can beat non-private clustering on the same data.
	it("never reports a private method below the non-private floor", () => {
		for (const row of PUBLISHED_WCSS) {
			for (const method of BENCHMARK_METHODS) {
				for (const value of row.wcss[method]) {
					expect(value).toBeGreaterThanOrEqual(row.nonPrivate);
				}
			}
		}
	});

	it("spot-checks values against the published table", () => {
		// K=2, N=100, d=2 — first block of Table II.
		expect(find(2, 100, 2).wcss.RUGNIK).toEqual([
			6.114, 6.002, 3.824, 2.417, 1.862, 1.537,
		]);
		expect(find(2, 100, 2).nonPrivate).toBe(1.249);
		// K=8, N=1600, d=3 — last block, the widest RUGNIK/EUGkM margin.
		expect(find(8, 1600, 3).wcss.EUGkM).toEqual([
			20.103, 12.695, 11.826, 6.868, 5.071, 4.097,
		]);
		expect(find(8, 1600, 3).wcss.RUGNIK).toEqual([
			13.341, 9.611, 6.609, 5.085, 4.564, 4.136,
		]);
	});
});

describe("applyOverrides", () => {
	const row = find(2, 100, 2);

	it("returns the input untouched when there are no overrides", () => {
		expect(applyOverrides(PUBLISHED_WCSS, {})).toBe(PUBLISHED_WCSS);
	});

	it("replaces just the addressed cell", () => {
		const key = cellKey(row, "IBM", 2);
		const result = applyOverrides(PUBLISHED_WCSS, { [key]: 99.5 });
		const updated = result.find((r) => r.K === 2 && r.N === 100 && r.d === 2)!;

		expect(updated.wcss.IBM[2]).toBe(99.5);
		// Neighbours in the same row, and the same cell in other methods, stand.
		expect(updated.wcss.IBM[1]).toBe(row.wcss.IBM[1]);
		expect(updated.wcss.IBM[3]).toBe(row.wcss.IBM[3]);
		expect(updated.wcss.RUGNIK[2]).toBe(row.wcss.RUGNIK[2]);
	});

	it("does not mutate the published table", () => {
		const before = row.wcss.IBM[0];
		applyOverrides(PUBLISHED_WCSS, { [cellKey(row, "IBM", 0)]: 1234 });
		expect(find(2, 100, 2).wcss.IBM[0]).toBe(before);
	});

	it("overrides the non-private floor separately", () => {
		const result = applyOverrides(PUBLISHED_WCSS, { [nonPrivateKey(row)]: 0.5 });
		const updated = result.find((r) => r.K === 2 && r.N === 100 && r.d === 2)!;
		expect(updated.nonPrivate).toBe(0.5);
		expect(updated.wcss.IBM).toEqual(row.wcss.IBM);
	});

	// d is part of the address, so the d=2 and d=3 halves of one (K, N) cannot
	// be confused for each other.
	it("keeps the two dimensionalities distinct", () => {
		const result = applyOverrides(PUBLISHED_WCSS, {
			[cellKey({ K: 2, N: 100, d: 2 }, "GCC", 0)]: 1,
		});
		expect(result.find((r) => r.K === 2 && r.N === 100 && r.d === 2)!.wcss.GCC[0]).toBe(1);
		expect(result.find((r) => r.K === 2 && r.N === 100 && r.d === 3)!.wcss.GCC[0]).toBe(
			find(2, 100, 3).wcss.GCC[0]
		);
	});

	it("lets an override change which method wins a column", () => {
		const result = applyOverrides(PUBLISHED_WCSS, {
			[cellKey(row, "RUGNIK", 0)]: 999,
		});
		const updated = result.find((r) => r.K === 2 && r.N === 100 && r.d === 2)!;
		expect(bestMethodAt(updated, 0)).not.toBe("RUGNIK");
	});
});

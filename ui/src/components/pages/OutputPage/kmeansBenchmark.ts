/**
 * Published WCSS benchmark for RUGNIK against the other DP k-means
 * implementations — Table I of the DP design note, Table II of the arXiv draft.
 *
 * Source: "On the Optimal Number of Grids for Differentially Private
 * Non-Interactive K-Means Clustering", submitted to SPCOM 2026.
 * https://arxiv.org/pdf/2603.26963
 *
 * Transcribed from the paper, not computed here. Everything in this file is a
 * published figure about synthetic benchmark data — it has nothing to do with
 * the user's own run, and no result from the enclave ever flows into it.
 *
 * The dialog lets a user override any cell (kept in localStorage, per browser)
 * so a number can be corrected or updated ahead of a rebuild. PUBLISHED_WCSS
 * stays the baseline that "Reset" returns to.
 */

/** Privacy budgets the paper sweeps, in column order. */
export const BENCHMARK_EPSILONS = [0.1, 0.15, 0.25, 0.4, 0.6, 1.0] as const;

export const BENCHMARK_METHODS = ["IBM", "GCC", "EUGkM", "RUGNIK"] as const;
export type BenchmarkMethod = (typeof BENCHMARK_METHODS)[number];

/** Ours — the row the comparison exists to make visible. */
export const OUR_METHOD: BenchmarkMethod = "RUGNIK";

export const METHOD_LABELS: Record<BenchmarkMethod, string> = {
	IBM: "IBM diffprivlib (DPLloyd)",
	GCC: "Google coreset (GCC)",
	EUGkM: "EUGkM",
	RUGNIK: "RUGNIK (ours)",
};

export type BenchmarkDimension = 2 | 3;

export interface BenchmarkRow {
	/** Number of clusters. */
	K: number;
	/** Dataset size. */
	N: number;
	/** Dimensionality of the synthetic data. */
	d: BenchmarkDimension;
	/** WCSS per method, aligned index-for-index with BENCHMARK_EPSILONS. */
	wcss: Record<BenchmarkMethod, number[]>;
	/** Non-private k-means on the same data. A floor, independent of epsilon. */
	nonPrivate: number;
}

export const PUBLISHED_WCSS: BenchmarkRow[] = [
	{
		K: 2,
		N: 100,
		d: 2,
		nonPrivate: 1.249,
		wcss: {
			IBM: [28.556, 28.014, 26.775, 24.757, 22.498, 18.5],
			GCC: [15.035, 14.772, 14.233, 13.434, 12.486, 10.95],
			EUGkM: [16.523, 16.523, 3.968, 3.621, 3.509, 2.479],
			RUGNIK: [6.114, 6.002, 3.824, 2.417, 1.862, 1.537],
		},
	},
	{
		K: 2,
		N: 100,
		d: 3,
		nonPrivate: 1.9,
		wcss: {
			IBM: [45.597, 44.86, 43.051, 40.357, 36.978, 30.918],
			GCC: [19.99, 19.673, 19.044, 18.092, 16.897, 14.952],
			EUGkM: [21.355, 21.355, 21.355, 6.931, 6.413, 3.797],
			RUGNIK: [13.091, 10.604, 8.214, 6.286, 4.651, 3.8],
		},
	},
	{
		K: 2,
		N: 200,
		d: 2,
		nonPrivate: 2.458,
		wcss: {
			IBM: [54.555, 52.172, 47.163, 41.049, 33.716, 23.594],
			GCC: [29.165, 28.144, 26.179, 23.632, 20.849, 16.854],
			EUGkM: [33.19, 7.483, 6.977, 5.01, 4.882, 2.927],
			RUGNIK: [9.077, 6.682, 4.041, 3.253, 2.93, 2.696],
		},
	},
	{
		K: 2,
		N: 200,
		d: 3,
		nonPrivate: 3.838,
		wcss: {
			IBM: [87.687, 84.612, 77.367, 67.751, 57.027, 42.012],
			GCC: [38.866, 37.671, 35.308, 32.112, 28.565, 23.281],
			EUGkM: [42.708, 14.98, 12.883, 12.182, 7.294, 6.885],
			RUGNIK: [18.004, 14.964, 10.428, 8.089, 5.697, 4.838],
		},
	},
	{
		K: 2,
		N: 400,
		d: 2,
		nonPrivate: 4.955,
		wcss: {
			IBM: [99.167, 90.287, 74.488, 56.616, 40.557, 23.96],
			GCC: [54.828, 51.176, 44.937, 37.717, 31.434, 33.692],
			EUGkM: [14.302, 13.848, 9.766, 6.054, 5.31, 5.088],
			RUGNIK: [9.576, 7.434, 6.03, 5.504, 5.283, 5.112],
		},
	},
	{
		K: 2,
		N: 400,
		d: 3,
		nonPrivate: 7.69,
		wcss: {
			IBM: [161.077, 148.092, 124.883, 98.466, 74.151, 46.804],
			GCC: [73.927, 69.408, 61.617, 52.404, 43.356, 36.734],
			EUGkM: [27.464, 25.472, 14.949, 13.869, 9.39, 8.966],
			RUGNIK: [24.739, 18.323, 14.962, 10.228, 9.389, 8.447],
		},
	},
	{
		K: 4,
		N: 200,
		d: 2,
		nonPrivate: 0.683,
		wcss: {
			IBM: [16.669, 16.408, 15.917, 15.092, 14.043, 12.053],
			GCC: [18.926, 18.436, 17.558, 16.442, 15.302, 13.607],
			EUGkM: [21.808, 4.533, 4.533, 2.66, 2.594, 1.423],
			RUGNIK: [4.508, 3.249, 2.0, 1.357, 1.032, 0.844],
		},
	},
	{
		K: 4,
		N: 200,
		d: 3,
		nonPrivate: 1.319,
		wcss: {
			IBM: [30.666, 30.231, 29.297, 27.748, 25.788, 22.417],
			GCC: [22.871, 22.414, 21.55, 20.348, 19.042, 17.023],
			EUGkM: [25.145, 8.14, 7.62, 7.371, 3.981, 3.685],
			RUGNIK: [8.849, 8.309, 5.92, 4.493, 3.03, 2.184],
		},
	},
	{
		K: 4,
		N: 400,
		d: 2,
		nonPrivate: 1.382,
		wcss: {
			IBM: [32.278, 31.015, 29.13, 26.104, 22.679, 17.309],
			GCC: [36.17, 34.569, 31.911, 28.971, 26.022, 21.663],
			EUGkM: [9.133, 9.132, 5.218, 3.012, 1.89, 1.624],
			RUGNIK: [5.259, 3.319, 2.297, 1.797, 1.654, 1.515],
		},
	},
	{
		K: 4,
		N: 400,
		d: 3,
		nonPrivate: 2.662,
		wcss: {
			IBM: [58.917, 57.131, 53.059, 47.888, 42.125, 33.462],
			GCC: [43.9, 42.285, 39.422, 35.987, 32.513, 27.311],
			EUGkM: [15.708, 15.125, 8.276, 7.443, 4.42, 4.082],
			RUGNIK: [13.693, 10.488, 7.124, 5.099, 3.884, 3.345],
		},
	},
	{
		K: 4,
		N: 800,
		d: 2,
		nonPrivate: 2.815,
		wcss: {
			IBM: [60.079, 55.842, 48.604, 39.834, 30.918, 20.287],
			GCC: [66.463, 61.989, 55.171, 47.79, 40.181, 35.657],
			EUGkM: [10.938, 10.649, 6.087, 3.35, 3.068, 2.93],
			RUGNIK: [5.481, 4.153, 3.427, 3.166, 3.051, 2.947],
		},
	},
	{
		K: 4,
		N: 800,
		d: 3,
		nonPrivate: 5.367,
		wcss: {
			IBM: [109.706, 102.227, 89.782, 75.045, 60.635, 43.174],
			GCC: [82.116, 76.997, 68.908, 59.966, 50.976, 39.202],
			EUGkM: [28.825, 15.879, 14.798, 8.231, 6.405, 5.853],
			RUGNIK: [18.022, 12.075, 9.173, 6.985, 6.336, 5.865],
		},
	},
	{
		K: 8,
		N: 400,
		d: 2,
		nonPrivate: 0.362,
		wcss: {
			IBM: [8.981, 8.903, 8.664, 8.343, 7.898, 7.063],
			GCC: [20.018, 19.134, 17.668, 16.065, 14.54, 12.479],
			EUGkM: [6.408, 6.408, 2.431, 2.05, 1.331, 0.874],
			RUGNIK: [2.723, 1.944, 1.268, 0.785, 0.601, 0.481],
		},
	},
	{
		K: 8,
		N: 400,
		d: 3,
		nonPrivate: 0.946,
		wcss: {
			IBM: [20.068, 19.835, 19.366, 18.585, 17.603, 15.829],
			GCC: [26.408, 25.543, 24.034, 22.298, 20.531, 18.073],
			EUGkM: [8.361, 8.352, 5.347, 5.044, 3.187, 2.986],
			RUGNIK: [6.975, 6.383, 4.564, 3.341, 2.395, 1.721],
		},
	},
	{
		K: 8,
		N: 800,
		d: 2,
		nonPrivate: 0.701,
		wcss: {
			IBM: [17.419, 16.989, 16.176, 14.889, 13.41, 10.952],
			GCC: [37.018, 34.49, 30.835, 27.167, 23.624, 18.502],
			EUGkM: [4.8, 4.783, 4.253, 1.761, 1.28, 0.835],
			RUGNIK: [3.082, 2.012, 1.322, 0.972, 0.865, 0.794],
		},
	},
	{
		K: 8,
		N: 800,
		d: 3,
		nonPrivate: 1.847,
		wcss: {
			IBM: [38.841, 37.896, 36.046, 33.368, 30.134, 24.807],
			GCC: [49.828, 47.18, 43.113, 38.757, 34.549, 28.448],
			EUGkM: [16.616, 10.258, 9.796, 5.923, 3.607, 2.63],
			RUGNIK: [10.532, 8.159, 5.461, 3.888, 3.074, 2.524],
		},
	},
	{
		K: 8,
		N: 1600,
		d: 2,
		nonPrivate: 1.409,
		wcss: {
			IBM: [33.091, 31.331, 28.304, 24.307, 20.137, 14.435],
			GCC: [65.587, 59.517, 51.077, 42.144, 33.696, 27.025],
			EUGkM: [8.351, 5.227, 3.454, 2.144, 1.595, 1.497],
			RUGNIK: [3.06, 2.286, 1.869, 1.662, 1.587, 1.539],
		},
	},
	{
		K: 8,
		N: 1600,
		d: 3,
		nonPrivate: 3.718,
		wcss: {
			IBM: [73.421, 69.868, 63.186, 54.705, 45.614, 33.253],
			GCC: [90.567, 83.593, 73.68, 63.118, 52.809, 39.647],
			EUGkM: [20.103, 12.695, 11.826, 6.868, 5.071, 4.097],
			RUGNIK: [13.341, 9.611, 6.609, 5.085, 4.564, 4.136],
		},
	},
];

/* ── User overrides ──────────────────────────────────────────────────────────
 *
 * Every cell is editable in the dialog. Edits are keyed per cell and kept in
 * localStorage, so a wrong or superseded figure can be corrected in the browser
 * without a rebuild, and "Reset" drops back to PUBLISHED_WCSS above.
 *
 * Per-browser and per-viewer by nature — this is a convenience for whoever is
 * presenting, not shared state. Every access is guarded: a private window or
 * blocked site data makes localStorage throw rather than return empty.
 */

const OVERRIDE_KEY = "spider.kmeansBenchmarkOverrides";

/** Cell address: one method's WCSS at one epsilon, in one (K, N, d) row. */
export const cellKey = (
	row: Pick<BenchmarkRow, "K" | "N" | "d">,
	method: BenchmarkMethod,
	epsilonIndex: number
): string => `${row.K}:${row.N}:${row.d}:${method}:${epsilonIndex}`;

/** Cell address for a row's non-private reference value. */
export const nonPrivateKey = (row: Pick<BenchmarkRow, "K" | "N" | "d">): string =>
	`${row.K}:${row.N}:${row.d}:nonPrivate`;

export type BenchmarkOverrides = Record<string, number>;

export function loadOverrides(): BenchmarkOverrides {
	try {
		const raw = localStorage.getItem(OVERRIDE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object") return {};
		// Keep only finite numbers — a hand-edited or half-written value must not
		// be able to put NaN into the table.
		return Object.fromEntries(
			Object.entries(parsed as Record<string, unknown>)
				.map(([key, value]) => [key, Number(value)] as const)
				.filter(([, value]) => Number.isFinite(value))
		);
	} catch {
		return {};
	}
}

export function saveOverrides(overrides: BenchmarkOverrides): void {
	try {
		localStorage.setItem(OVERRIDE_KEY, JSON.stringify(overrides));
	} catch {
		// Storage unavailable or full — the edit still applies for this session.
	}
}

export function clearOverrides(): void {
	try {
		localStorage.removeItem(OVERRIDE_KEY);
	} catch {
		// Nothing to do; the caller resets its own state regardless.
	}
}

/** The published table with any overrides laid over it. Never mutates input. */
export function applyOverrides(
	rows: BenchmarkRow[],
	overrides: BenchmarkOverrides
): BenchmarkRow[] {
	if (!overrides || Object.keys(overrides).length === 0) return rows;

	return rows.map((row) => {
		const wcss = {} as Record<BenchmarkMethod, number[]>;
		BENCHMARK_METHODS.forEach((method) => {
			wcss[method] = row.wcss[method].map((value, index) => {
				const override = overrides[cellKey(row, method, index)];
				return override === undefined ? value : override;
			});
		});
		const nonPrivateOverride = overrides[nonPrivateKey(row)];
		return {
			...row,
			wcss,
			nonPrivate: nonPrivateOverride === undefined ? row.nonPrivate : nonPrivateOverride,
		};
	});
}

/** Index of the lowest value in a column, for highlighting the winner. */
export function bestMethodAt(
	row: BenchmarkRow,
	epsilonIndex: number
): BenchmarkMethod | null {
	let best: BenchmarkMethod | null = null;
	let bestValue = Infinity;
	BENCHMARK_METHODS.forEach((method) => {
		const value = row.wcss[method][epsilonIndex];
		if (Number.isFinite(value) && value < bestValue) {
			bestValue = value;
			best = method;
		}
	});
	return best;
}

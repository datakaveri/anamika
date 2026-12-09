/**
 * Differentially private k-means: form shape, validation, and submit payload.
 *
 * K-means is the fourth DP query, alongside mean, histogram and count. It groups
 * records into K clusters and returns one representative point per cluster, so a
 * result is a handful of coordinates rather than a single noisy scalar.
 *
 * Two rules here are privacy requirements rather than preferences, and both are
 * about what must NOT be filled in for the user:
 *
 *   bounds    the valid range of each attribute. Both numbers appear in the
 *             output, so a range read off the data would publish the most
 *             extreme record in the file.
 *   n_public  the approximate dataset size, likewise echoed in the output — the
 *             exact row count is exactly what it must not be.
 *
 * Neither has a default, and nothing in this module or the form derives one from
 * the loaded dataset. They come from the user's domain knowledge, which is why
 * the fields ask for "the range you'd expect in general" rather than "the range".
 *
 * The first cut is deliberately narrow: item level only, exactly two numeric
 * attributes (the result graphs are 2-D), and no convergence plot.
 */

export const KMEANS_QUERY = "kmeans";

/** The graphs are 2-D, so the picker takes exactly two columns. */
export const KMEANS_ATTRIBUTE_COUNT = 2;

export const KMEANS_K_MIN = 2;
export const KMEANS_K_MAX = 20;

export type GridMethod = "rugnik" | "eugkm";
export type NegativeWeightPolicy = "floor" | "keep";

/** Live-form bound pair. Held as strings while the user is typing. */
export interface KmeansBound {
	min?: number | string;
	max?: number | string;
}

export interface KmeansQueryValue {
	query: typeof KMEANS_QUERY;
	attributes?: string[];
	bounds?: Record<string, KmeansBound>;
	K?: number | string;
	epsilon?: number | string;
	n_public?: number | string;
	grid_method?: GridMethod;
	m?: number | string;
	n_init?: number | string;
	max_iter?: number | string;
	seed?: number | string;
	negative_weight_policy?: NegativeWeightPolicy;
}

/**
 * Engine-side defaults for the advanced fields.
 *
 * The form shows these as its own initial values, and buildKmeansPayload omits
 * any field still equal to one — so an untouched advanced section produces the
 * documented minimal config rather than a block restating the engine's own
 * defaults back at it.
 */
export const KMEANS_ENGINE_DEFAULTS = {
	grid_method: "rugnik" as GridMethod,
	n_init: 10,
	max_iter: 30,
	negative_weight_policy: "floor" as NegativeWeightPolicy,
};

/** Epsilon presets offered as one-click choices next to the number field. */
export const KMEANS_EPSILON_PRESETS: { label: string; value: number }[] = [
	{ label: "High privacy", value: 0.1 },
	{ label: "Balanced", value: 0.5 },
	{ label: "High accuracy", value: 1.0 },
];

/**
 * How epsilon trades privacy for accuracy, as the engine resolves it.
 *
 * Computed for a 100,000-row dataset with K=4 — the grid also depends on
 * n_public and K, so these are illustrative rather than a lookup table.
 */
export const KMEANS_EPSILON_GUIDANCE: {
	epsilon: string;
	grid: string;
	noise: string;
	character: string;
}[] = [
	{ epsilon: "0.01", grid: "13 × 13", noise: "100", character: "Very private, coarse" },
	{ epsilon: "0.1", grid: "27 × 27", noise: "10", character: "Strong privacy" },
	{ epsilon: "0.5", grid: "47 × 47", noise: "2", character: "Balanced" },
	{ epsilon: "1.0", grid: "60 × 60", noise: "1", character: "Good accuracy" },
	{ epsilon: "10.0", grid: "137 × 137", noise: "0.1", character: "Weak privacy" },
];

export const KMEANS_K_HINT =
	"If clusters look merged, or one region of the chart has no cluster marker, try a larger K.";

export const KMEANS_BOUNDS_HELPER =
	"Enter the range you'd expect for this field in general, not the range in this file. Values outside it are clipped to the edge.";

export const KMEANS_N_PUBLIC_HELPER =
	"A rounded or published figure is ideal — e.g. 100000 rather than the exact count.";

/**
 * A fresh k-means query.
 *
 * `bounds` and `n_public` are deliberately absent: see the note at the top of
 * this file. K and epsilon carry starting points that come from the engine's
 * guidance, not from any dataset.
 */
export const buildDefaultKmeansQuery = (): KmeansQueryValue => ({
	query: KMEANS_QUERY,
	attributes: [],
	bounds: {},
	K: 4,
	epsilon: 0.5,
	grid_method: KMEANS_ENGINE_DEFAULTS.grid_method,
	n_init: KMEANS_ENGINE_DEFAULTS.n_init,
	max_iter: KMEANS_ENGINE_DEFAULTS.max_iter,
	negative_weight_policy: KMEANS_ENGINE_DEFAULTS.negative_weight_policy,
});

export const isKmeansQuery = (query: unknown): boolean =>
	(query as { query?: string })?.query === KMEANS_QUERY;

export const isNumericColumn = (
	column: string,
	columnTypes: Record<string, string> | undefined
): boolean => {
	const type = columnTypes?.[column];
	return type === "int" || type === "float";
};

/** Columns k-means is allowed to offer. Categorical columns are never listed. */
export const numericColumns = (
	columns: string[] | undefined,
	columnTypes: Record<string, string> | undefined
): string[] => (columns ?? []).filter((column) => isNumericColumn(column, columnTypes));

const isBlank = (value: unknown): boolean =>
	value === undefined || value === null || value === "";

const asNumber = (value: unknown): number | null => {
	if (isBlank(value)) return null;
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : null;
};

const isWholeNumber = (value: unknown): boolean => {
	const parsed = asNumber(value);
	return parsed !== null && Number.isInteger(parsed);
};

/**
 * One problem with a k-means query, addressed to the user.
 *
 * `key` identifies the control so the form can mark it; `message` is the same
 * sentence whether it appears under the field or in the Run button's blocker
 * list, so a user never sees two different phrasings of one problem.
 */
export interface KmeansIssue {
	key: string;
	field: string;
	message: string;
}

/**
 * Everything wrong with a k-means query, in field order.
 *
 * These mirror the engine's own CONFIG_INVALID rules so the user finds out while
 * the field is still in front of them, rather than from a failed run. The engine
 * remains the authority — it revalidates, and its message is displayed verbatim
 * if something still gets through.
 */
export function validateKmeansQuery(
	query: KmeansQueryValue | undefined | null,
	columnTypes: Record<string, string> | undefined
): KmeansIssue[] {
	const issues: KmeansIssue[] = [];
	if (!query) return issues;

	const attributes = Array.isArray(query.attributes)
		? query.attributes.filter((a) => !isBlank(a))
		: [];

	if (attributes.length !== KMEANS_ATTRIBUTE_COUNT) {
		issues.push({
			key: "attributes",
			field: "Attributes",
			message: `K-means needs exactly ${KMEANS_ATTRIBUTE_COUNT} numeric columns — the cluster chart plots one against the other.`,
		});
	} else if (attributes[0] === attributes[1]) {
		issues.push({
			key: "attributes",
			field: "Attributes",
			message: "Pick two different columns.",
		});
	}

	attributes.forEach((attribute) => {
		if (!isNumericColumn(attribute, columnTypes)) {
			issues.push({
				key: `attributes:${attribute}`,
				field: "Attributes",
				message: `K-means needs numeric columns; ${attribute} isn't numeric.`,
			});
		}
	});

	attributes.forEach((attribute) => {
		const bound = query.bounds?.[attribute];
		const min = asNumber(bound?.min);
		const max = asNumber(bound?.max);

		if (min === null || max === null) {
			issues.push({
				key: `bounds:${attribute}`,
				field: `Valid range for ${attribute}`,
				message: `Enter both a minimum and a maximum for ${attribute}. They describe the range you'd expect for the field in general — the engine clips values outside it.`,
			});
			return;
		}
		if (max <= min) {
			issues.push({
				key: `bounds:${attribute}`,
				field: `Valid range for ${attribute}`,
				message: `The maximum for ${attribute} must be greater than its minimum.`,
			});
		}
	});

	const k = asNumber(query.K);
	if (!isWholeNumber(query.K) || k === null || k < KMEANS_K_MIN || k > KMEANS_K_MAX) {
		issues.push({
			key: "K",
			field: "K",
			message: `K must be a whole number between ${KMEANS_K_MIN} and ${KMEANS_K_MAX}.`,
		});
	}

	const epsilon = asNumber(query.epsilon);
	if (epsilon === null || epsilon <= 0) {
		issues.push({
			key: "epsilon",
			field: "Epsilon",
			message: "Epsilon must be greater than 0. Lower is more private and less accurate.",
		});
	}

	const nPublic = asNumber(query.n_public);
	if (!isWholeNumber(query.n_public) || nPublic === null || nPublic <= 0) {
		issues.push({
			key: "n_public",
			field: "Approximate dataset size",
			message:
				"Approximate dataset size is required. Enter a rounded figure you're happy to publish, such as 100000 — not the exact row count.",
		});
	}

	if (!isBlank(query.m)) {
		const m = asNumber(query.m);
		if (!isWholeNumber(query.m) || m === null || m < 1) {
			issues.push({
				key: "m",
				field: "Grid resolution",
				message: "Grid resolution must be a whole number of 1 or more, or left blank to choose it automatically.",
			});
		} else if (k !== null && k > m * m) {
			// The engine rejects this as CONFIG_INVALID: there is nothing to put in
			// a cluster once K exceeds the number of grid bins.
			issues.push({
				key: "m",
				field: "Grid resolution",
				message: `A grid resolution of ${m} gives ${m * m} bins, fewer than K=${k}. Raise the resolution or lower K.`,
			});
		}
	}

	if (!isWholeNumber(query.n_init) || (asNumber(query.n_init) ?? 0) < 1) {
		issues.push({
			key: "n_init",
			field: "Restarts",
			message: "Restarts must be a whole number of 1 or more.",
		});
	}

	if (!isWholeNumber(query.max_iter) || (asNumber(query.max_iter) ?? 0) < 1) {
		issues.push({
			key: "max_iter",
			field: "Maximum iterations",
			message: "Maximum iterations must be a whole number of 1 or more.",
		});
	}

	if (!isBlank(query.seed) && !isWholeNumber(query.seed)) {
		issues.push({
			key: "seed",
			field: "Random seed",
			message: "Random seed must be a whole number, or left blank.",
		});
	}

	return issues;
}

/**
 * The k-means block the enclave receives.
 *
 * Only the documented fields, and only those the user actually set: an advanced
 * field left at the engine's own default is omitted rather than echoed back, so
 * a straightforward run produces exactly the config in the query's spec.
 *
 * The diagnostic and debug-plot switches (include_diagnostics,
 * debug_plot_raw_points, debug_plot_max_points, max_cells, plot_show_grid_mass
 * and the plot_*_filename overrides) are never emitted. include_diagnostics
 * returns un-noised counts and the debug plots draw real records onto the
 * image — both would hand back the data the query exists to protect.
 */
export function buildKmeansPayload(
	query: KmeansQueryValue
): Record<string, unknown> {
	const attributes = (Array.isArray(query.attributes) ? query.attributes : []).filter(
		(attribute) => !isBlank(attribute)
	);

	const bounds: Record<string, { min: number; max: number }> = {};
	attributes.forEach((attribute) => {
		const bound = query.bounds?.[attribute];
		const min = asNumber(bound?.min);
		const max = asNumber(bound?.max);
		if (min === null || max === null) return;
		bounds[attribute] = { min, max };
	});

	const payload: Record<string, unknown> = {
		query: KMEANS_QUERY,
		epsilon: asNumber(query.epsilon),
		attributes,
		bounds,
		K: asNumber(query.K),
		grid_method: query.grid_method ?? KMEANS_ENGINE_DEFAULTS.grid_method,
		n_public: asNumber(query.n_public),
	};

	// `m` overrides grid_method, so it only travels when explicitly set.
	if (!isBlank(query.m)) payload.m = asNumber(query.m);
	if (!isBlank(query.seed)) payload.seed = asNumber(query.seed);

	const nInit = asNumber(query.n_init);
	if (nInit !== null && nInit !== KMEANS_ENGINE_DEFAULTS.n_init) payload.n_init = nInit;

	const maxIter = asNumber(query.max_iter);
	if (maxIter !== null && maxIter !== KMEANS_ENGINE_DEFAULTS.max_iter) {
		payload.max_iter = maxIter;
	}

	if (
		query.negative_weight_policy &&
		query.negative_weight_policy !== KMEANS_ENGINE_DEFAULTS.negative_weight_policy
	) {
		payload.negative_weight_policy = query.negative_weight_policy;
	}

	return payload;
}

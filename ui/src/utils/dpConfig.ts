import { KMEANS_QUERY, buildKmeansPayload } from "@/utils/dpKmeans";

/**
 * Normalise a DP dataset block into the shape the enclave reads.
 *
 * The form accumulates a query's parameters loosely — a leftover `attribute`
 * from before the type was switched to count, a `bin_width` from before the
 * histogram was rebinned by count — and the enclave should receive only the
 * fields that belong to the query actually being run. So each query is rebuilt
 * from a whitelist rather than passed through.
 *
 * Two legacy shapes are absorbed here rather than pushed onto the engine:
 *
 *  - a block with `query` and its parameters flat at the top level, which is
 *    what this UI emitted before `queries` existed, and what a hand-written or
 *    chat-supplied config still tends to look like;
 *  - a lone k-means query, which goes back OUT flat for the same reason: that is
 *    the shape k-means is documented with, and a one-element array is not
 *    something its path has been asked to read.
 *
 * Mutating would be easier to drop into the caller but harder to test and to
 * reason about, since `finalOutput` is shared with the k-anonymisation branches.
 * This returns a new block.
 */
export function normalizeDpBlock(
	block: Record<string, any> | null | undefined
): Record<string, any> {
	if (!block) return {};

	const dpConfig: Record<string, any> = { ...block };

	const sourceQueries =
		Array.isArray(dpConfig.queries) && dpConfig.queries.length > 0
			? dpConfig.queries
			: [
					{
						query: dpConfig.query || "mean",
						attribute: dpConfig.attribute,
						bin_width: dpConfig.bin_width,
						epsilon: dpConfig.epsilon,
						min_value: dpConfig.min_value,
						max_value: dpConfig.max_value,
						count_attribute: dpConfig.count_attribute,
						count_operator: dpConfig.count_operator,
						count_value: dpConfig.count_value,
						bins: dpConfig.bins,
						U: dpConfig.U,
						V: dpConfig.V,
						// K-means fields, for a flat block that predates `queries`.
						attributes: dpConfig.attributes,
						bounds: dpConfig.bounds,
						K: dpConfig.K,
						n_public: dpConfig.n_public,
						grid_method: dpConfig.grid_method,
						m: dpConfig.m,
						n_init: dpConfig.n_init,
						max_iter: dpConfig.max_iter,
						seed: dpConfig.seed,
						negative_weight_policy: dpConfig.negative_weight_policy,
					},
			  ];

	const queries = sourceQueries.map((query: any) => {
		const queryType = query?.query || "mean";

		// K-means carries a different parameter set entirely — per-attribute
		// bounds instead of a single min/max pair, plus the grid controls — so it
		// builds its own block rather than sharing the shape below.
		if (queryType === KMEANS_QUERY) {
			return buildKmeansPayload(query);
		}

		const normalizedQuery: Record<string, any> = {
			query: queryType,
			epsilon: query?.epsilon,
			min_value: query?.min_value,
			max_value: query?.max_value,
		};

		if (queryType === "count") {
			normalizedQuery.count_attribute =
				query?.count_attribute ?? query?.attribute ?? dpConfig.attribute;
			normalizedQuery.count_operator = query?.count_operator;
			normalizedQuery.count_value = query?.count_value;
		} else {
			normalizedQuery.attribute =
				query?.attribute ?? query?.count_attribute ?? dpConfig.attribute;
		}

		// A histogram is binned one of two ways: a bin WIDTH, or a bin COUNT with
		// an explicit range (U to V). Whichever the query carries is passed
		// through — dropping the unfamiliar one would silently rebin the result at
		// the engine's own default.
		if (queryType === "histogram") {
			["bin_width", "bins", "U", "V"].forEach((key) => {
				const value = query?.[key];
				if (value !== undefined && value !== null && value !== "") {
					normalizedQuery[key] = value;
				}
			});
		}

		return normalizedQuery;
	});

	// Everything a query owns is now on the query. Anything of the same name left
	// at block level came from a flat legacy config, has already been read into
	// sourceQueries, and would otherwise travel twice.
	[
		"query",
		"attribute",
		"bin_width",
		"epsilon",
		"min_value",
		"max_value",
		"count_attribute",
		"count_operator",
		"count_value",
		"bins",
		"U",
		"V",
		"attributes",
		"bounds",
		"K",
		"n_public",
		"grid_method",
		"m",
		"n_init",
		"max_iter",
		"seed",
		"negative_weight_policy",
	].forEach((key) => delete dpConfig[key]);

	// A run that is nothing but k-means goes out as the flat block the engine
	// documents for it: `query` and its parameters directly under the dataset
	// key, no `queries` array.
	if (queries.length === 1 && queries[0]?.query === KMEANS_QUERY) {
		delete dpConfig.queries;
		return { ...dpConfig, ...queries[0] };
	}

	return { ...dpConfig, queries };
}

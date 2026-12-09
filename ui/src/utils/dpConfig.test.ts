import { describe, it, expect } from "bun:test";
import { normalizeDpBlock } from "./dpConfig";

/**
 * These three cases are the configs the DP demo samples are pre-filled with,
 * asserted against the payload the enclave is meant to receive. They are the
 * contract: if one of them changes shape, a demo run changes behaviour.
 */
describe("normalizeDpBlock — the three DP samples", () => {
	it("water_connections: mean", () => {
		const block = {
			level: "item",
			queries: [
				{
					query: "mean",
					attribute: "monthly_consumption_kl",
					epsilon: 1.0,
					min_value: 0,
					max_value: 300,
				},
			],
			insensitive_columns: ["connection_id", "consumer_name"],
		};

		expect(normalizeDpBlock(block)).toEqual({
			level: "item",
			insensitive_columns: ["connection_id", "consumer_name"],
			queries: [
				{
					query: "mean",
					attribute: "monthly_consumption_kl",
					epsilon: 1.0,
					min_value: 0,
					max_value: 300,
				},
			],
		});
	});

	it("bus_trips: histogram binned by count across an explicit range", () => {
		const block = {
			level: "item",
			queries: [
				{
					query: "histogram",
					attribute: "trip_duration_min",
					epsilon: 1.0,
					U: 0,
					V: 180,
					bins: 9,
					min_value: 0,
					max_value: 180,
				},
			],
		};

		expect(normalizeDpBlock(block)).toEqual({
			level: "item",
			queries: [
				{
					query: "histogram",
					attribute: "trip_duration_min",
					epsilon: 1.0,
					min_value: 0,
					max_value: 180,
					bins: 9,
					U: 0,
					V: 180,
				},
			],
		});
	});

	it("property_assessments: k-means, emitted flat", () => {
		const block = {
			level: "item",
			queries: [
				{
					query: "kmeans",
					attributes: ["built_up_area_sqft", "annual_rental_value_inr"],
					bounds: {
						built_up_area_sqft: { min: 0, max: 8000 },
						annual_rental_value_inr: { min: 0, max: 4000000 },
					},
					K: 4,
					epsilon: 1.0,
					n_public: 50000,
					grid_method: "rugnik",
					n_init: 10,
					max_iter: 30,
					seed: 42,
					negative_weight_policy: "floor",
				},
			],
		};

		// No `queries` array: a lone k-means query is the flat shape the engine
		// documents. n_init/max_iter/negative_weight_policy are omitted because
		// they hold the engine's own defaults.
		expect(normalizeDpBlock(block)).toEqual({
			level: "item",
			query: "kmeans",
			epsilon: 1.0,
			attributes: ["built_up_area_sqft", "annual_rental_value_inr"],
			bounds: {
				built_up_area_sqft: { min: 0, max: 8000 },
				annual_rental_value_inr: { min: 0, max: 4000000 },
			},
			K: 4,
			grid_method: "rugnik",
			n_public: 50000,
			seed: 42,
		});
	});
});

describe("normalizeDpBlock", () => {
	it("drops a field belonging to a query type that is no longer selected", () => {
		const block = {
			level: "item",
			queries: [
				{
					query: "count",
					// Left behind by an earlier mean configuration.
					attribute: "Age",
					count_attribute: "Age",
					count_operator: ">",
					count_value: 40,
					epsilon: 0.1,
					min_value: 0,
					max_value: 100,
					bin_width: 10,
				},
			],
		};

		const queries = normalizeDpBlock(block).queries;
		expect(queries[0]).toEqual({
			query: "count",
			epsilon: 0.1,
			min_value: 0,
			max_value: 100,
			count_attribute: "Age",
			count_operator: ">",
			count_value: 40,
		});
		expect(queries[0]).not.toHaveProperty("bin_width");
		expect(queries[0]).not.toHaveProperty("attribute");
	});

	it("reads a flat legacy block into a query", () => {
		expect(
			normalizeDpBlock({
				level: "item",
				query: "mean",
				attribute: "Age",
				epsilon: 0.5,
				min_value: 0,
				max_value: 100,
			})
		).toEqual({
			level: "item",
			queries: [
				{ query: "mean", attribute: "Age", epsilon: 0.5, min_value: 0, max_value: 100 },
			],
		});
	});

	it("reads a flat legacy k-means block and emits it flat again", () => {
		const result = normalizeDpBlock({
			level: "item",
			query: "kmeans",
			attributes: ["a", "b"],
			bounds: { a: { min: 0, max: 1 }, b: { min: 0, max: 2 } },
			K: 3,
			epsilon: 0.5,
			n_public: 1000,
			grid_method: "eugkm",
		});
		expect(result.queries).toBeUndefined();
		expect(result.K).toBe(3);
		expect(result.grid_method).toBe("eugkm");
	});

	// Only a LONE k-means goes out flat; mixed with another query it stays in the
	// array, because there is nowhere else for the second query to live.
	it("keeps k-means in the array when it shares the run", () => {
		const result = normalizeDpBlock({
			level: "item",
			queries: [
				{ query: "mean", attribute: "Age", epsilon: 0.1, min_value: 0, max_value: 100 },
				{
					query: "kmeans",
					attributes: ["a", "b"],
					bounds: { a: { min: 0, max: 1 }, b: { min: 0, max: 2 } },
					K: 2,
					epsilon: 0.5,
					n_public: 1000,
				},
			],
		});
		expect(result.queries).toHaveLength(2);
		expect(result.queries[1].query).toBe("kmeans");
		expect(result).not.toHaveProperty("K");
	});

	it("never leaves a query parameter at block level", () => {
		const result = normalizeDpBlock({
			level: "item",
			query: "histogram",
			attribute: "Age",
			bin_width: 5,
			epsilon: 0.2,
			min_value: 0,
			max_value: 100,
		});
		for (const key of ["query", "attribute", "bin_width", "epsilon", "min_value", "max_value"]) {
			expect(result).not.toHaveProperty(key);
		}
	});

	it("survives an empty block", () => {
		expect(normalizeDpBlock(null)).toEqual({});
		expect(normalizeDpBlock(undefined)).toEqual({});
	});
});

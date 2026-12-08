import { describe, it, expect } from "bun:test";
import {
	buildDefaultKmeansQuery,
	buildKmeansPayload,
	numericColumns,
	validateKmeansQuery,
	type KmeansQueryValue,
} from "./dpKmeans";

const COLUMN_TYPES: Record<string, string> = {
	Age: "int",
	"PIN Code": "int",
	Score: "float",
	Gender: "string",
	District: "string",
};

const validQuery = (): KmeansQueryValue => ({
	query: "kmeans",
	attributes: ["Age", "PIN Code"],
	bounds: {
		Age: { min: 0, max: 100 },
		"PIN Code": { min: 100000, max: 700000 },
	},
	K: 4,
	epsilon: 1.0,
	n_public: 100000,
	grid_method: "rugnik",
	n_init: 10,
	max_iter: 30,
	negative_weight_policy: "floor",
});

const keys = (issues: { key: string }[]) => issues.map((i) => i.key);

describe("buildDefaultKmeansQuery", () => {
	// The privacy guarantee, as a test: both values are echoed into the output,
	// so a default derived from the data would publish it.
	it("leaves bounds and n_public for the user to supply", () => {
		const query = buildDefaultKmeansQuery();
		expect(query.bounds).toEqual({});
		expect(query.n_public).toBeUndefined();
	});

	it("starts from the engine's own advanced defaults", () => {
		const query = buildDefaultKmeansQuery();
		expect(query.grid_method).toBe("rugnik");
		expect(query.n_init).toBe(10);
		expect(query.max_iter).toBe(30);
		expect(query.negative_weight_policy).toBe("floor");
		expect(query.m).toBeUndefined();
		expect(query.seed).toBeUndefined();
	});
});

describe("numericColumns", () => {
	it("offers only numeric columns", () => {
		expect(numericColumns(Object.keys(COLUMN_TYPES), COLUMN_TYPES)).toEqual([
			"Age",
			"PIN Code",
			"Score",
		]);
	});

	it("offers nothing when types are unknown", () => {
		expect(numericColumns(["Age"], undefined)).toEqual([]);
	});
});

describe("validateKmeansQuery", () => {
	it("accepts a complete query", () => {
		expect(validateKmeansQuery(validQuery(), COLUMN_TYPES)).toEqual([]);
	});

	it("requires exactly two attributes", () => {
		const one = { ...validQuery(), attributes: ["Age"] };
		expect(keys(validateKmeansQuery(one, COLUMN_TYPES))).toContain("attributes");

		const three = { ...validQuery(), attributes: ["Age", "PIN Code", "Score"] };
		expect(keys(validateKmeansQuery(three, COLUMN_TYPES))).toContain("attributes");
	});

	it("rejects the same column twice", () => {
		const query = {
			...validQuery(),
			attributes: ["Age", "Age"],
			bounds: { Age: { min: 0, max: 100 } },
		};
		const messages = validateKmeansQuery(query, COLUMN_TYPES).map((i) => i.message);
		expect(messages).toContain("Pick two different columns.");
	});

	it("names the offending column when one is not numeric", () => {
		const query = {
			...validQuery(),
			attributes: ["Age", "Gender"],
			bounds: { Age: { min: 0, max: 100 }, Gender: { min: 0, max: 1 } },
		};
		const messages = validateKmeansQuery(query, COLUMN_TYPES).map((i) => i.message);
		expect(messages).toContain("K-means needs numeric columns; Gender isn't numeric.");
	});

	it("requires both bounds on every attribute", () => {
		const query = validQuery();
		query.bounds = { Age: { min: 0 }, "PIN Code": { min: 100000, max: 700000 } };
		expect(keys(validateKmeansQuery(query, COLUMN_TYPES))).toContain("bounds:Age");
	});

	it("requires max above min", () => {
		const query = validQuery();
		query.bounds = {
			Age: { min: 100, max: 100 },
			"PIN Code": { min: 100000, max: 700000 },
		};
		const messages = validateKmeansQuery(query, COLUMN_TYPES).map((i) => i.message);
		expect(messages).toContain("The maximum for Age must be greater than its minimum.");
	});

	it("accepts a zero minimum", () => {
		const query = validQuery();
		query.bounds = { Age: { min: 0, max: 1 }, "PIN Code": { min: 0, max: 700000 } };
		expect(validateKmeansQuery(query, COLUMN_TYPES)).toEqual([]);
	});

	it("holds K to a whole number between 2 and 20", () => {
		for (const K of [1, 21, 2.5, "", "abc"]) {
			expect(keys(validateKmeansQuery({ ...validQuery(), K }, COLUMN_TYPES))).toContain("K");
		}
		for (const K of [2, 20, "7"]) {
			expect(keys(validateKmeansQuery({ ...validQuery(), K }, COLUMN_TYPES))).not.toContain("K");
		}
	});

	it("requires a positive epsilon", () => {
		for (const epsilon of [0, -1, ""]) {
			expect(keys(validateKmeansQuery({ ...validQuery(), epsilon }, COLUMN_TYPES))).toContain(
				"epsilon"
			);
		}
		expect(keys(validateKmeansQuery({ ...validQuery(), epsilon: 0.01 }, COLUMN_TYPES))).not.toContain(
			"epsilon"
		);
	});

	it("requires a positive whole n_public", () => {
		for (const n_public of [undefined, "", 0, -5, 1.5]) {
			expect(
				keys(validateKmeansQuery({ ...validQuery(), n_public }, COLUMN_TYPES))
			).toContain("n_public");
		}
	});

	it("treats a blank grid resolution as automatic", () => {
		expect(keys(validateKmeansQuery({ ...validQuery(), m: "" }, COLUMN_TYPES))).not.toContain("m");
	});

	it("rejects a grid too small to hold K clusters", () => {
		const query = { ...validQuery(), K: 20, m: 4 };
		const messages = validateKmeansQuery(query, COLUMN_TYPES).map((i) => i.message);
		expect(messages).toContain(
			"A grid resolution of 4 gives 16 bins, fewer than K=20. Raise the resolution or lower K."
		);
	});

	it("checks the advanced numbers", () => {
		expect(keys(validateKmeansQuery({ ...validQuery(), n_init: 0 }, COLUMN_TYPES))).toContain("n_init");
		expect(keys(validateKmeansQuery({ ...validQuery(), max_iter: 0 }, COLUMN_TYPES))).toContain("max_iter");
		expect(keys(validateKmeansQuery({ ...validQuery(), seed: 1.5 }, COLUMN_TYPES))).toContain("seed");
		expect(keys(validateKmeansQuery({ ...validQuery(), seed: 42 }, COLUMN_TYPES))).not.toContain("seed");
	});
});

describe("buildKmeansPayload", () => {
	it("produces the documented config for a straightforward run", () => {
		expect(buildKmeansPayload(validQuery())).toEqual({
			query: "kmeans",
			epsilon: 1.0,
			attributes: ["Age", "PIN Code"],
			bounds: {
				Age: { min: 0, max: 100 },
				"PIN Code": { min: 100000, max: 700000 },
			},
			K: 4,
			grid_method: "rugnik",
			n_public: 100000,
		});
	});

	it("coerces the strings the form hands back", () => {
		const query: KmeansQueryValue = {
			...validQuery(),
			K: "4",
			epsilon: "0.5",
			n_public: "100000",
			bounds: { Age: { min: "0", max: "100" }, "PIN Code": { min: "1", max: "2" } },
		};
		const payload = buildKmeansPayload(query);
		expect(payload.K).toBe(4);
		expect(payload.epsilon).toBe(0.5);
		expect(payload.n_public).toBe(100000);
		expect(payload.bounds).toEqual({
			Age: { min: 0, max: 100 },
			"PIN Code": { min: 1, max: 2 },
		});
	});

	it("sends the advanced fields only once they differ from the engine default", () => {
		const payload = buildKmeansPayload({
			...validQuery(),
			m: 47,
			seed: 42,
			n_init: 25,
			max_iter: 50,
			negative_weight_policy: "keep",
		});
		expect(payload.m).toBe(47);
		expect(payload.seed).toBe(42);
		expect(payload.n_init).toBe(25);
		expect(payload.max_iter).toBe(50);
		expect(payload.negative_weight_policy).toBe("keep");
	});

	// include_diagnostics returns un-noised counts and the debug plots draw real
	// records onto the image. Neither may ever leave this UI.
	it("never emits a diagnostic or debug-plot switch", () => {
		const payload = buildKmeansPayload({
			...validQuery(),
			// Fields a caller might smuggle in through a chat override or a sample.
			...({
				include_diagnostics: true,
				debug_plot_raw_points: true,
				debug_plot_max_points: 500,
				max_cells: 10,
				plot_show_grid_mass: true,
				plot_filename: "x.png",
			} as Record<string, unknown>),
		} as KmeansQueryValue);

		for (const forbidden of [
			"include_diagnostics",
			"debug_plot_raw_points",
			"debug_plot_max_points",
			"max_cells",
			"plot_show_grid_mass",
			"plot_filename",
			"plot_grid_filename",
			"plot_convergence_filename",
		]) {
			expect(payload).not.toHaveProperty(forbidden);
		}
	});

	it("drops bounds for a column that is no longer selected", () => {
		const query = validQuery();
		query.bounds = { ...query.bounds, Score: { min: 0, max: 10 } };
		expect(Object.keys(buildKmeansPayload(query).bounds as object)).toEqual([
			"Age",
			"PIN Code",
		]);
	});
});

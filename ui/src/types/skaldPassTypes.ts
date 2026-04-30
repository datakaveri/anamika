export interface ParameterGridCell {
	k: number;
	suppression_limit: number;
	best_node: number[];
	dm_star: number;
	num_equivalence_classes: number;
	suppression_count: number;
	feasible: boolean;
}

export interface Pass1Response {
	pass: "pass1";
	k_optimal: number;
	suppression_limit: number;
	parameter_grid: ParameterGridCell[];
	total_records: number;
}

export type PassMode = "no_bounds" | "two_pass";

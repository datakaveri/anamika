import axios from "axios";
import { tee_url, privacy_timeouts } from "@/environments/environments";
import { CategoricalHierarchy, HierarchyLattice } from "@/types/privacyAssistantTypes";

export interface BuildHierarchyColumn {
	column: string;
	values: string[];
}

const toHierarchies = (payload: Record<string, HierarchyLattice>): CategoricalHierarchy[] =>
	Object.entries(payload)
		.filter(([, lattice]) => lattice != null && typeof lattice === "object")
		.map(([column, lattice]) => ({
			column,
			lattice,
			coverage: ("*" in lattice ? "partial" : "complete") as "partial" | "complete",
		}));

// Response is { column: lattice, ... } — a flat Record<string, HierarchyLattice>
export const buildHierarchyApi = async (
	columns: BuildHierarchyColumn[],
	sessionId?: string | null,
): Promise<CategoricalHierarchy[]> => {
	const res = await axios({
		url: `${tee_url.url}/build-hierarchy`,
		method: "post",
		headers: { "content-type": "application/json" },
		data: { ...(sessionId && { session_id: sessionId }), columns },
		timeout: privacy_timeouts.hierarchyMs,
	});
	const data = res.data;
	// Normalise: bare Record, { hierarchies: Record }, or legacy array
	if (Array.isArray(data)) return data as CategoricalHierarchy[];
	if (data && typeof data === "object" && "hierarchies" in data) {
		const inner = (data as any).hierarchies;
		return Array.isArray(inner) ? inner : toHierarchies(inner);
	}
	return toHierarchies(data as Record<string, HierarchyLattice>);
};

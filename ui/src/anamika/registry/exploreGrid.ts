/**
 * "Explore k first": the AO runs the parameter grid and stops in
 * AWAITING_APPROVAL. GET /jobs/{id}/grid returns a read-only link to measure/.
 * measure/summary.enc (k_summary) is {summary_version: 1, grid: [{id, ...cell}],
 * extra}. For kanon the cells are SKALD Pass 1 cells (k, suppression_limit,
 * dm_star, feasible, ...) plus the opaque `id`, which is what POST /approve
 * takes. The AO never learns k.
 */
import { aad, openObject } from "../bundle/bundleCrypto";
import type { Pass1Response, ParameterGridCell } from "@/types/skaldPassTypes";
import { childUrl } from "../transfer/blobUpload";

export type GridCell = ParameterGridCell & { id: string };

export interface ExploreGrid { pass1: Pass1Response; cells: GridCell[]; extra: Record<string, unknown> }

/**
 * Adapt the contract's grid to the shape ParameterGrid already renders.
 * Pass1Response's headline fields come from `extra` when the apply driver
 * provides them (k_optimal, suppression_limit, total_records); otherwise the
 * feasible cell with the lowest dm_star is the recommendation.
 */
export function toPass1(grid: GridCell[], extra: Record<string, unknown> = {}): Pass1Response {
	const feasible = grid.filter((c) => c.feasible);
	const best = [...(feasible.length ? feasible : grid)].sort((a, b) => a.dm_star - b.dm_star)[0];
	return {
		pass: "pass1",
		k_optimal: typeof extra.k_optimal === "number" ? extra.k_optimal : best?.k ?? 0,
		suppression_limit: typeof extra.suppression_limit === "number" ? extra.suppression_limit : best?.suppression_limit ?? 0,
		total_records: typeof extra.total_records === "number" ? extra.total_records : 0,
		parameter_grid: grid,
	};
}

export const cellFor = (g: ExploreGrid, k: number, sl: number) =>
	g.cells.find((c) => c.k === k && Math.abs(c.suppression_limit - sl) < 1e-4);

export async function fetchExploreGrid(a: {
	gridUrl: string; jobId: string; summaryKey: CryptoKey;
	fetchImpl?: (u: string) => Promise<Response>;
}): Promise<ExploreGrid> {
	const f = a.fetchImpl ?? ((u) => fetch(u));
	const r = await f(childUrl(a.gridUrl, "summary.enc"));
	if (!r.ok) throw new Error(`Could not read the parameter grid (HTTP ${r.status}).`);
	const pt = await openObject(a.summaryKey, aad.measureSummary(a.jobId), new Uint8Array(await r.arrayBuffer()));
	const m = JSON.parse(new TextDecoder().decode(pt));
	if (m?.summary_version !== 1 || !Array.isArray(m.grid)) throw new Error("The parameter grid has an unexpected shape.");
	const cells: GridCell[] = m.grid;
	if (cells.some((c) => typeof c?.id !== "string" || !c.id)) throw new Error("A grid cell has no id.");
	const extra = m.extra ?? {};
	return { pass1: toPass1(cells, extra), cells, extra };
}

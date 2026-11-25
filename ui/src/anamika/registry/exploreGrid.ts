/**
 * "Explore k first": the AO runs the parameter grid and stops in
 * AWAITING_APPROVAL. The grid is encrypted (k_summary), so the AO never learns
 * k; the browser decrypts it, shows it with the existing ParameterGrid, and the
 * user's pick goes back through POST /approve as an opaque choice id.
 *
 * ASSUMPTIONS (contract gaps, reported): the grid is measure/summary.enc and
 * its plaintext is the existing Pass1Response; each cell may carry an opaque
 * `id`, and when it does not the id is "k=<k>;sl=<suppression_limit>".
 */
import { aad, openObject } from "../bundle/bundleCrypto";
import type { Pass1Response, ParameterGridCell } from "@/types/skaldPassTypes";
import { childUrl } from "../transfer/blobUpload";

export const choiceId = (c: ParameterGridCell & { id?: string }) => c.id ?? `k=${c.k};sl=${c.suppression_limit}`;

export async function fetchExploreGrid(a: {
	downloadUrl: string; jobId: string; summaryKey: CryptoKey;
	fetchImpl?: (u: string) => Promise<Response>;
}): Promise<Pass1Response> {
	const f = a.fetchImpl ?? ((u) => fetch(u));
	const root = a.downloadUrl.replace(/apply\/?(?=\?|$)/, "");
	const r = await f(childUrl(root, "measure/summary.enc"));
	if (!r.ok) throw new Error(`Could not read the parameter grid (HTTP ${r.status}).`);
	const pt = await openObject(a.summaryKey, aad.measureSummary(a.jobId), new Uint8Array(await r.arrayBuffer()));
	const grid = JSON.parse(new TextDecoder().decode(pt));
	if (!Array.isArray(grid?.parameter_grid)) throw new Error("The parameter grid has an unexpected shape.");
	return grid as Pass1Response;
}

/**
 * Field-level diff between an original FHIR Bundle and its anonymised copy,
 * for the output page's Before / After view (Kailash, 2026-11-22: colour each
 * field, not the whole box: changed fields green, removed fields red).
 *
 * Nothing can be matched by id: SKALD replaces every resource id with a keyed
 * pseudonym and rewrites references to match. So resources are paired by
 * content instead: within one resource type, each anonymised resource goes to
 * the original sharing the most unchanged leaf values (codes, status, units
 * survive anonymisation). Arrays are paired the same way, so a removed
 * identifier doesn't shift every identifier after it out of line. Leftovers on
 * both sides are paired in order, as "changed"; leftovers on one side only
 * were removed (original side) or added (anonymised side).
 *
 * Pure and synchronous; runs in the browser on the decrypted output.
 */

export type FieldStatus = "same" | "changed" | "removed" | "added";

export interface DiffLeaf {
	/** Path on its own side, e.g. identifier[1].value. */
	path: string;
	value: string;
	status: FieldStatus;
}

export interface DiffResource {
	key: string;
	type: string;
	leaves: DiffLeaf[];
	/** dropped: the original had it and the output does not. */
	status: "kept" | "dropped" | "added";
	changed: number;
	removed: number;
}

export interface BundleDiff {
	before: DiffResource[];
	after: DiffResource[];
}

type Json = unknown;
const isObj = (v: Json): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);
const isPrim = (v: Json) => v === null || typeof v !== "object";

/** "path=value" for every leaf, with array indices removed, for similarity. */
function signature(v: Json, path = "", out: string[] = []): string[] {
	if (Array.isArray(v)) v.forEach((x) => signature(x, `${path}[]`, out));
	else if (isObj(v)) for (const [k, x] of Object.entries(v)) signature(x, path ? `${path}.${k}` : k, out);
	else out.push(`${path}=${String(v)}`);
	return out;
}

function similarity(sigA: Set<string>, sigB: string[]): number {
	let n = 0;
	for (const s of sigB) if (sigA.has(s)) n++;
	return n;
}

/** Pairs of indices [i in b, j in a]; unpaired indices are left out. */
function align(b: Json[], a: Json[]): [number, number][] {
	const sb = b.map((x) => (isPrim(x) ? [`=${String(x)}`] : signature(x)));
	const sa = a.map((x) => new Set(isPrim(x) ? [`=${String(x)}`] : signature(x)));
	const cand: [number, number, number][] = [];
	for (let i = 0; i < b.length; i++)
		for (let j = 0; j < a.length; j++) {
			const s = similarity(sa[j], sb[i]);
			if (s > 0) cand.push([s, i, j]);
		}
	cand.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2] - y[2]);
	const usedB = new Set<number>();
	const usedA = new Set<number>();
	const pairs: [number, number][] = [];
	for (const [, i, j] of cand) {
		if (usedB.has(i) || usedA.has(j)) continue;
		usedB.add(i);
		usedA.add(j);
		pairs.push([i, j]);
	}
	// Whatever is left on both sides was changed beyond recognition (a hashed
	// value in an array of strings): pair it in order.
	const restB = b.map((_, i) => i).filter((i) => !usedB.has(i));
	const restA = a.map((_, j) => j).filter((j) => !usedA.has(j));
	for (let k = 0; k < Math.min(restB.length, restA.length); k++) pairs.push([restB[k], restA[k]]);
	return pairs.sort((x, y) => x[0] - y[0]);
}

function emitAll(v: Json, path: string, status: FieldStatus, out: DiffLeaf[]) {
	if (Array.isArray(v)) v.forEach((x, i) => emitAll(x, `${path}[${i}]`, status, out));
	else if (isObj(v)) for (const [k, x] of Object.entries(v)) emitAll(x, path ? `${path}.${k}` : k, status, out);
	else out.push({ path, value: String(v), status });
}

function walk(b: Json, a: Json, pb: string, pa: string, outB: DiffLeaf[], outA: DiffLeaf[]) {
	if (a === undefined) return emitAll(b, pb, "removed", outB);
	if (b === undefined) return emitAll(a, pa, "added", outA);
	if (Array.isArray(b) && Array.isArray(a)) {
		const pairs = align(b, a);
		const pairedB = new Set(pairs.map(([i]) => i));
		const pairedA = new Set(pairs.map(([, j]) => j));
		// Keep each side in its own order.
		const byB = new Map(pairs);
		b.forEach((x, i) => {
			if (pairedB.has(i)) {
				const j = byB.get(i)!;
				walk(x, a[j], `${pb}[${i}]`, `${pa}[${j}]`, outB, outA);
			} else emitAll(x, `${pb}[${i}]`, "removed", outB);
		});
		a.forEach((x, j) => {
			if (!pairedA.has(j)) emitAll(x, `${pa}[${j}]`, "added", outA);
		});
		return;
	}
	if (isObj(b) && isObj(a)) {
		for (const k of Object.keys(b)) walk(b[k], a[k], pb ? `${pb}.${k}` : k, pa ? `${pa}.${k}` : k, outB, outA);
		for (const k of Object.keys(a)) if (!(k in b)) emitAll(a[k], pa ? `${pa}.${k}` : k, "added", outA);
		return;
	}
	if (isPrim(b) && isPrim(a)) {
		const status: FieldStatus = String(b) === String(a) ? "same" : "changed";
		outB.push({ path: pb, value: String(b), status });
		outA.push({ path: pa, value: String(a), status });
		return;
	}
	// An object became a primitive or the other way round.
	emitAll(b, pb, "removed", outB);
	emitAll(a, pa, "added", outA);
}

type Resource = Record<string, Json> & { resourceType: string };

function resourcesOf(doc: Json): Resource[] {
	const entries = isObj(doc) && Array.isArray(doc.entry) ? doc.entry : [];
	return entries
		.map((e) => (isObj(e) ? e.resource : undefined))
		.filter((r): r is Resource => isObj(r) && typeof r.resourceType === "string");
}

const withoutType = (r: Resource) => {
	const { resourceType: _t, ...rest } = r;
	return rest;
};

function summarise(type: string, key: string, leaves: DiffLeaf[], status: DiffResource["status"]): DiffResource {
	return {
		key,
		type,
		leaves,
		status,
		changed: leaves.filter((l) => l.status === "changed" || l.status === "added").length,
		removed: leaves.filter((l) => l.status === "removed").length,
	};
}

/** Field-level diff of two bundles. Each side keeps its own resource order. */
export function diffBundles(beforeDoc: Json, afterDoc: Json): BundleDiff {
	const before = resourcesOf(beforeDoc);
	const after = resourcesOf(afterDoc);
	const outBefore = new Map<number, DiffResource>();
	const outAfter = new Map<number, DiffResource>();

	const types = new Set([...before, ...after].map((r) => r.resourceType));
	for (const type of types) {
		const bi = before.map((r, i) => [r, i] as const).filter(([r]) => r.resourceType === type);
		const ai = after.map((r, i) => [r, i] as const).filter(([r]) => r.resourceType === type);
		const pairs = align(
			bi.map(([r]) => withoutType(r)),
			ai.map(([r]) => withoutType(r)),
		);
		const pairedB = new Set(pairs.map(([i]) => i));
		const pairedA = new Set(pairs.map(([, j]) => j));
		for (const [i, j] of pairs) {
			const lb: DiffLeaf[] = [];
			const la: DiffLeaf[] = [];
			walk(withoutType(bi[i][0]), withoutType(ai[j][0]), "", "", lb, la);
			outBefore.set(bi[i][1], summarise(type, `b${bi[i][1]}`, lb, "kept"));
			outAfter.set(ai[j][1], summarise(type, `a${ai[j][1]}`, la, "kept"));
		}
		bi.forEach(([r, idx], i) => {
			if (pairedB.has(i)) return;
			const lb: DiffLeaf[] = [];
			emitAll(withoutType(r), "", "removed", lb);
			outBefore.set(idx, summarise(type, `b${idx}`, lb, "dropped"));
		});
		ai.forEach(([r, idx], j) => {
			if (pairedA.has(j)) return;
			const la: DiffLeaf[] = [];
			emitAll(withoutType(r), "", "added", la);
			outAfter.set(idx, summarise(type, `a${idx}`, la, "added"));
		});
	}
	return {
		before: before.map((_, i) => outBefore.get(i)!),
		after: after.map((_, i) => outAfter.get(i)!),
	};
}

/** Leaves of one bundle with no comparison (all "same"), for when the
 *  original is not available in this browser. */
export function plainResources(doc: Json): DiffResource[] {
	return resourcesOf(doc).map((r, i) => {
		const leaves: DiffLeaf[] = [];
		emitAll(withoutType(r), "", "same", leaves);
		return summarise(r.resourceType, `p${i}`, leaves, "kept");
	});
}

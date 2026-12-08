/**
 * FHIR Bundle → SKALD `fhir_bundle` config, from the three sheet levels.
 *
 * Kailash, 2026-11-22: when the input is a FHIR Bundle, the user picks Level 1,
 * 2 or 3 from the data owner's sheet, the config fills itself in, and the user
 * can search any FHIR element and change its technique.
 *
 * Steps:
 * 1. Each sheet row (fhirLevels.generated.ts) gets a technique: the chosen
 *    level's, unless the user overrode it.
 * 2. Each row covers some SKALD targets (fhirPathMap.ts). Several rows can
 *    claim the same target, because SKALD can't tell, say, an Aadhaar
 *    identifier from an ART number. The safest technique among them wins,
 *    and every row involved is told which row forced it.
 * 3. Each target turns into SKALD rules by its kind (see fhirPathMap.ts),
 *    plus a fixed structural keep list, Observation code rules from the
 *    sheet's NHA field names, and a propagation sweep.
 *
 * free_text: SKALD's fhir_bundle treats free_text exactly like keep. It
 * assumes NER cleaned the text upstream. So, by default, a free_text field is
 * suppressed. The user can release free text: as-is, or, once the enclave runs
 * skald-fta's FHIR mode (`nerFreeText`, environments.ts fhir_free_text), cleaned
 * by NER first. skald-fta then reads `free_text_anonymization.paths`, the same
 * globs as the free_text bucket.
 *
 * Needs SKALD 4.1 (predicates, drop_resources, scoped code rules, code-rule
 * masking, output_names). ghcr.io/datakaveri/skald:latest is 4.1.0 since
 * 2026-11-22 and the TEEs pull :latest per job.
 */

import { FHIR_SHEET_ROWS, type FhirMaskKind, type FhirSheetRow, type FhirTechnique } from "./fhirLevels.generated";
import { FHIR_PATH_MAP, type FhirPathEntry, type FhirTarget } from "./fhirPathMap";

export type FhirLevel = 1 | 2 | 3;
export type FhirFreeTextMode = "suppress" | "release";

export interface FhirSelection {
	/** Level for every block without its own. */
	level: FhirLevel;
	/** Per-block level, keyed by block number (1–9). */
	blockLevels: Record<number, FhirLevel>;
	/** Per-row technique chosen by the user, keyed by row id. */
	overrides: Record<string, FhirTechnique>;
	freeText: FhirFreeTextMode;
	/** Name output bundles by a keyed hash of the input name (SKALD output_names
	 *  "pseudonym"). NHA input names are case ids, which would otherwise travel
	 *  in clear on the released file names. */
	pseudonymNames: boolean;
}

export const DEFAULT_FHIR_SELECTION: FhirSelection = {
	level: 2,
	blockLevels: {},
	overrides: {},
	freeText: "suppress",
	pseudonymNames: true,
};

/** Protection order. Hash beats mask on a shared target: a mask leaves digits. */
const RANK: Record<FhirTechnique, number> = { keep: 0, free_text: 1, mask: 2, hash: 3, suppress: 4 };

export const TECHNIQUE_LABEL: Record<FhirTechnique, string> = {
	keep: "Keep",
	free_text: "Free text",
	mask: "Mask",
	hash: "Hash",
	suppress: "Suppress",
};

/** Structural elements every level keeps. With no sheet row behind them, the
 *  default would suppress them, and the bundle would lose its shape or every
 *  code. A sheet row naming the same element wins, being narrower. */
export const FHIR_STRUCTURAL_KEEP: readonly string[] = [
	"Bundle.type",
	"**.status",
	"**.intent",
	"**.use",
	"**.meta.profile[]",
	"**.coding[].system",
	"**.coding[].code",
	"**.coding[].display",
	"**.coding[].version",
	"**.code.text",
	"**.type.text",
	"**.category[].text",
	"QuestionnaireResponse.item.**.linkId",
];

// Character positions in an ISO date-time ("2025-04-17T10:30:00+05:30").
const KEEP_YEAR_MONTH = [9, 10, 12, 13, 15, 16, 18, 19];
const KEEP_YEAR = [6, 7, ...KEEP_YEAR_MONTH];

export interface SkaldMaskingEntry {
	column: string;
	masking_char: string;
	apply_order: string[];
	characters_to_mask?: number[];
	regex_patterns?: { regex: string; mask_groups: Record<string, "full"> }[];
}

/**
 * The SKALD masking entry for one target.
 *
 * SKALD's regex masking uses the Rust regex crate, which has no lookahead. A
 * pattern that fails to match leaves the value in clear, so every pattern here
 * always matches. (Before SKALD 4.1 a group was masked at its text's FIRST
 * occurrence in the match, not its own position; 4.1 fixed that, and these
 * patterns are safe under both.)
 */
function maskingEntry(glob: string, kind: FhirMaskKind, level: FhirLevel): SkaldMaskingEntry {
	const base = { column: glob, masking_char: "*" };
	switch (kind) {
		case "date_year":
			return { ...base, apply_order: ["characters"], characters_to_mask: KEEP_YEAR };
		case "date_l2_month_l3_year":
			return { ...base, apply_order: ["characters"], characters_to_mask: level === 3 ? KEEP_YEAR : KEEP_YEAR_MONTH };
		case "first3":
			// PIN 560037 → 560***. Positions, not a regex: the trailing group
			// can repeat the leading digits, and SKALD would mask those instead.
			return { ...base, apply_order: ["characters"], characters_to_mask: [4, 5, 6, 7, 8, 9, 10] };
		case "last4":
			return {
				...base,
				apply_order: ["regex"],
				regex_patterns: [{ regex: "^(.*?)(.{0,4})$", mask_groups: { "1": "full" } }],
			};
		case "phone_email":
			// Email → ****@domain; anything else → all but the last 4 characters.
			return {
				...base,
				apply_order: ["regex"],
				regex_patterns: [{ regex: "^(?:([^@]+)(@.+)|(.*?)(.{0,4}))$", mask_groups: { "1": "full", "3": "full" } }],
			};
	}
}

export interface FhirRuleSet {
	keep: string[];
	suppress: string[];
	hashing_with_salt: string[];
	free_text: string[];
	masking: SkaldMaskingEntry[];
	/** SKALD 4.1 resource selectors: drop the resource and references to it. */
	drop_resources: string[];
}

/** A code-rule mask: the masking entry with `code` in place of `column`. */
export type SkaldCodeMaskingEntry = Omit<SkaldMaskingEntry, "column"> & { code: string };

export interface FhirCodeRules {
	keep: string[];
	suppress: string[];
	hashing_with_salt: string[];
	free_text: string[];
	masking: SkaldCodeMaskingEntry[];
	/** Blocks for other resource types (SKALD allows keep and suppress there). */
	scoped: { resources: string[]; keep: string[]; suppress: string[] }[];
}

/** Globs that feed the propagation sweep when their target is not released.
 *  Identifier and telecom targets are added on top. */
const PROPAGATE_LEAVES = new Set(
	[
		"Patient.name.**",
		"Patient.address[].line[]",
		"Patient.address[].text",
		"Patient.address[].city",
		"Patient.address[].postalCode",
		"Patient.contact[].name.**",
		"RelatedPerson.name.**",
		"Practitioner.name.**",
		"Organization.name",
		"Organization.alias.**",
		"Coverage.subscriberId",
	].map((g) => g.toLowerCase()),
);

export interface ResolvedFhirRow {
	row: FhirSheetRow;
	entry: FhirPathEntry;
	level: FhirLevel;
	/** What the level says for this row. */
	levelTechnique: FhirTechnique;
	/** What the user picked (the level's, unless overridden). */
	chosen: FhirTechnique;
	modified: boolean;
	/** What SKALD will do to this row's targets: after the free-text mode and
	 *  shared-target resolution. "fixed" and "not_applied" rows say so. */
	effective: FhirTechnique | "fixed" | "not_applied";
	/** Other rows whose safer technique overrode this one on a shared target. */
	forcedBy: string[];
	/** The SKALD globs the row reaches, for display and search. */
	globs: string[];
}

export interface FhirResolution {
	rows: ResolvedFhirRow[];
	rules: FhirRuleSet;
	codeRules: FhirCodeRules;
	propagateFrom: string[];
}

export function rowLevel(row: FhirSheetRow, sel: FhirSelection): FhirLevel {
	return sel.blockLevels[row.block] ?? sel.level;
}

/** free_text is suppress unless the user releases free text. */
function applied(t: FhirTechnique, sel: FhirSelection): FhirTechnique {
	return t === "free_text" && sel.freeText === "suppress" ? "suppress" : t;
}

const targetKey = (t: FhirTarget) => `${t.kind}:${t.glob.toLowerCase()}`;

export function resolveFhir(sel: FhirSelection): FhirResolution {
	type Claim = { rowId: string; technique: FhirTechnique; mask: FhirMaskKind | null; level: FhirLevel };
	const claims = new Map<string, { target: FhirTarget; claims: Claim[] }>();
	const codeClaims = new Map<string, Claim[]>();
	// Scoped code rules, keyed by "<resources>\u0000<code>".
	const scopedClaims = new Map<string, Claim[]>();

	const base = FHIR_SHEET_ROWS.map((row) => {
		const entry = FHIR_PATH_MAP[row.id];
		if (!entry) throw new Error(`FHIR sheet row ${row.id} has no entry in fhirPathMap.ts`);
		const level = rowLevel(row, sel);
		const levelTechnique = row.levels[level - 1];
		const chosen = entry.fixed ? levelTechnique : (sel.overrides[row.id] ?? levelTechnique);
		const technique = applied(chosen, sel);
		if (!entry.fixed) {
			for (const target of entry.targets) {
				const k = targetKey(target);
				const slot = claims.get(k) ?? { target, claims: [] };
				slot.claims.push({ rowId: row.id, technique, mask: row.mask, level });
				claims.set(k, slot);
			}
			for (const code of [...row.nha, ...(entry.codes ?? [])]) {
				const k = code.toLowerCase();
				codeClaims.set(k, [...(codeClaims.get(k) ?? []), { rowId: row.id, technique, mask: row.mask, level }]);
			}
			if (entry.scopedCodes) {
				const scope = [...entry.scopedCodes.resources].sort().join(",");
				for (const code of entry.scopedCodes.codes) {
					const k = `${scope}\u0000${code.toLowerCase()}`;
					scopedClaims.set(k, [...(scopedClaims.get(k) ?? []), { rowId: row.id, technique, mask: row.mask, level }]);
				}
			}
		}
		return { row, entry, level, levelTechnique, chosen, technique };
	});

	const rules: FhirRuleSet = {
		keep: [...FHIR_STRUCTURAL_KEEP],
		suppress: [],
		hashing_with_salt: [],
		free_text: [],
		masking: [],
		drop_resources: [],
	};
	const propagateFrom: string[] = [];
	const winnerOf = new Map<string, Claim>();

	for (const [k, { target, claims: cs }] of claims) {
		const win = cs.reduce((a, b) => (RANK[b.technique] > RANK[a.technique] ? b : a));
		// The mask rule comes from whichever winning row has one.
		const mask = cs.find((c) => c.technique === win.technique && c.mask)?.mask ?? null;
		winnerOf.set(k, win);
		expandTarget(target, win.technique, mask, win.level, rules, propagateFrom);
	}

	const codeRules: FhirCodeRules = { keep: [], suppress: [], hashing_with_salt: [], free_text: [], masking: [], scoped: [] };
	for (const [code, cs] of codeClaims) {
		const win = cs.reduce((a, b) => (RANK[b.technique] > RANK[a.technique] ? b : a));
		const t = win.technique;
		if (t === "mask") {
			// SKALD 4.1 masks an Observation's value[x] by code. With no mask rule
			// on the row, or a date mask of a non-date value, there is nothing
			// safe to keep a part of, so the Observation is dropped instead.
			const mask = cs.find((c) => c.technique === "mask" && c.mask)?.mask ?? null;
			if (mask) {
				const { column: _column, ...spec } = maskingEntry("", mask, win.level);
				codeRules.masking.push({ code, ...spec });
			} else codeRules.suppress.push(code);
			continue;
		}
		codeRules[t === "hash" ? "hashing_with_salt" : t].push(code);
	}
	const scopes = new Map<string, FhirCodeRules["scoped"][number]>();
	for (const [k, cs] of scopedClaims) {
		const [scope, code] = k.split("\u0000");
		const win = cs.reduce((a, b) => (RANK[b.technique] > RANK[a.technique] ? b : a));
		const block = scopes.get(scope) ?? { resources: scope.split(","), keep: [], suppress: [] };
		// Only keep and suppress exist outside Observation (no value[x] to hash or
		// mask); anything protective becomes suppress, which drops the resource.
		(win.technique === "keep" || win.technique === "free_text" ? block.keep : block.suppress).push(code);
		scopes.set(scope, block);
	}
	codeRules.scoped = [...scopes.values()];

	const rows: ResolvedFhirRow[] = base.map(({ row, entry, level, levelTechnique, chosen, technique }) => {
		const forcedBy = new Set<string>();
		let effective: ResolvedFhirRow["effective"] = technique;
		if (entry.fixed) effective = "fixed";
		else if (!entry.targets.length && !row.nha.length && !entry.codes?.length && !entry.scopedCodes) effective = "not_applied";
		else {
			for (const t of entry.targets) {
				const win = winnerOf.get(targetKey(t));
				if (win && RANK[win.technique] > RANK[technique]) {
					forcedBy.add(win.rowId);
					if (RANK[win.technique] > RANK[effective as FhirTechnique]) effective = win.technique;
				}
			}
		}
		return {
			row,
			entry,
			level,
			levelTechnique,
			chosen,
			modified: chosen !== levelTechnique,
			effective,
			forcedBy: [...forcedBy],
			globs: entry.targets.map((t) => t.glob),
		};
	});

	const dedupe = (xs: string[]) => [...new Set(xs)];
	return {
		rows,
		rules: {
			keep: dedupe(rules.keep),
			suppress: dedupe(rules.suppress),
			hashing_with_salt: dedupe(rules.hashing_with_salt),
			free_text: dedupe(rules.free_text),
			masking: rules.masking,
			drop_resources: dedupe(rules.drop_resources),
		},
		codeRules: {
			keep: dedupe(codeRules.keep),
			suppress: dedupe(codeRules.suppress),
			hashing_with_salt: dedupe(codeRules.hashing_with_salt),
			free_text: dedupe(codeRules.free_text),
			masking: codeRules.masking,
			scoped: codeRules.scoped,
		},
		propagateFrom: dedupe(propagateFrom),
	};
}

/** One target and its winning technique → SKALD rules. */
function expandTarget(
	target: FhirTarget,
	t: FhirTechnique,
	mask: FhirMaskKind | null,
	level: FhirLevel,
	out: FhirRuleSet,
	propagateFrom: string[],
) {
	const g = target.glob;
	const released = t === "keep" || t === "free_text";

	if (target.kind === "resource") {
		// Suppress drops the whole resource and every reference to it. Anything
		// else leaves it to the resource's own path rules.
		if (t === "suppress") out.drop_resources.push(g);
		return;
	}
	if (target.kind === "references") {
		// SKALD pseudonymises every reference and fullUrl by itself; that is the
		// sheet's "hash". Suppress removes it (SKALD 4.1); "**.reference" is the
		// whole-bundle row, which takes the fullUrls too.
		if (t === "suppress") {
			out.suppress.push(g);
			if (g === "**.reference") out.suppress.push("Bundle.entry[].fullUrl");
		}
		return;
	}
	if (target.kind === "structure") {
		(t === "suppress" ? out.suppress : out.keep).push(g);
		return;
	}

	if (target.kind === "identifier" || target.kind === "telecom") {
		const all = `${g}.**`;
		const value = `${g}.**.value`;
		if (t === "suppress") out.suppress.push(all);
		else if (t === "keep") out.keep.push(all);
		else if (t === "free_text") out.free_text.push(all);
		else {
			if (t === "hash") out.hashing_with_salt.push(value);
			else out.masking.push(maskingEntry(value, mask ?? (target.kind === "telecom" ? "phone_email" : "last4"), level));
			// A hashed or masked value still says what it is: system ("Aadhaar"),
			// type (MR) and use stay. Without the type keep, a catch-all suppress
			// on the parent (Other ID documents) would strip an MR identifier's type.
			out.keep.push(`${g}.**.system`);
			if (target.kind === "identifier") out.keep.push(`${g}.type.**`);
			if (target.kind === "telecom") out.keep.push(`${g}.**.use`);
		}
		if (!released) propagateFrom.push(value);
		return;
	}

	if (t === "mask") {
		if (target.kind === "coded") out.keep.push(g);
		else if (target.kind === "date") out.masking.push(maskingEntry(g, mask?.startsWith("date") ? mask : "date_l2_month_l3_year", level));
		else if (mask && !mask.startsWith("date")) out.masking.push(maskingEntry(g, mask, level));
		// A text element with no mask rule has nothing safe to keep a part of.
		else out.suppress.push(g);
	} else if (t === "hash") out.hashing_with_salt.push(g);
	else if (t === "free_text") out.free_text.push(g);
	else if (t === "keep") out.keep.push(g);
	else out.suppress.push(g);

	if (!released && PROPAGATE_LEAVES.has(g.toLowerCase())) propagateFrom.push(g);
}

/** The fhir_bundle section key name, as the rest of the UI names a data type. */
export interface BuildFhirConfigOptions {
	dataType: string;
	selection: FhirSelection;
	/** Where the enclave stages the input (a bundle or a folder of them). */
	inputPath?: string;
	outputPath?: string;
	outputDirectory?: string;
	/** The enclave runs skald-fta's FHIR mode: released free text is NER-cleaned
	 *  first (on by default since 2026-11-22, environments.ts fhir_free_text).
	 *  With it off, released free text goes out as it arrived. */
	nerFreeText?: boolean;
}

export const FHIR_INPUT_PATH = "data";

/** The full config the enclave runs: `{data_type, [dataType]: {fhir_bundle: true, ...}}`. */
export function buildFhirSkaldConfig(opts: BuildFhirConfigOptions) {
	const { rules, codeRules, propagateFrom } = resolveFhir(opts.selection);
	// Observation rules stay a plain object when no other resource needs code
	// rules; with scoped blocks, SKALD 4.1 takes a list of blocks.
	const { scoped, masking: codeMasking, ...observationCodes } = codeRules;
	const observationBlock = {
		...nonEmptyLists(observationCodes),
		...(codeMasking.length ? { masking: codeMasking } : {}),
	};
	const codeRulesOut = scoped.length
		? [
				observationBlock,
				...scoped.map((b) => ({ resources: b.resources, ...nonEmptyLists({ keep: b.keep, suppress: b.suppress }) })),
			]
		: observationBlock;
	// skald-fta cleans exactly the fields SKALD will release as free text.
	// SKALD still requires `columns` whenever the block is enabled (bootstrap.rs
	// checks it before the FHIR flow starts; it never compares them with a CSV
	// header there), so the same list goes in both.
	const fta =
		opts.nerFreeText && opts.selection.freeText === "release" && rules.free_text.length
			? {
					free_text_anonymization: {
						enabled: true,
						paths: rules.free_text,
						columns: rules.free_text,
						minimum_confidence: 0.75,
						context_pii: true,
						on_failure: "fail",
					},
				}
			: {};
	const section = {
		fhir_bundle: true,
		dry_run: false,
		input_path: opts.inputPath ?? FHIR_INPUT_PATH,
		output_path: opts.outputPath ?? opts.dataType,
		output_directory: opts.outputDirectory ?? "output",
		default_action: "suppress",
		...(opts.selection.pseudonymNames ? { output_names: "pseudonym" } : {}),
		...nonEmptyLists({
			keep: rules.keep,
			suppress: rules.suppress,
			hashing_with_salt: rules.hashing_with_salt,
			free_text: rules.free_text,
		}),
		...(rules.masking.length ? { masking: rules.masking } : {}),
		...(rules.drop_resources.length ? { drop_resources: rules.drop_resources } : {}),
		code_rules: codeRulesOut,
		...fta,
		propagation: { enabled: true, min_length: 6, from: propagateFrom },
		// NHA converter identifiers carry this prefix; hash the id, not the prefix.
		hash_strip_prefixes: ["urn:layerkg:"],
		// Not read by SKALD (it refuses unknown keys, but skips "_" ones as
		// comments). Lets the output pages and a reloaded config show what the
		// user chose.
		_fhir_levels: {
			level: opts.selection.level,
			block_levels: opts.selection.blockLevels,
			overrides: opts.selection.overrides,
			free_text: opts.selection.freeText,
			ner_free_text: !!opts.nerFreeText,
		},
	};
	return { data_type: opts.dataType, [opts.dataType]: section };
}

function nonEmptyLists<T extends Record<string, unknown[]>>(o: T): Partial<T> {
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v.length)) as Partial<T>;
}

/** True for a parsed JSON document that is a FHIR Bundle. SKALD only processes
 *  files whose top level is `"resourceType": "Bundle"`. */
export function isFhirBundle(doc: unknown): boolean {
	return !!doc && typeof doc === "object" && !Array.isArray(doc) && (doc as { resourceType?: unknown }).resourceType === "Bundle";
}

/** The fhir_bundle section of a config, if it is one. */
export function fhirSection(config: unknown): Record<string, unknown> | null {
	if (!config || typeof config !== "object") return null;
	const c = config as Record<string, unknown>;
	const dt = typeof c.data_type === "string" ? c.data_type : null;
	const s = dt ? c[dt] : null;
	return s && typeof s === "object" && (s as Record<string, unknown>).fhir_bundle === true ? (s as Record<string, unknown>) : null;
}

/** Files up to this size are parsed whole to check for a Bundle. Larger ones
 *  are judged from their first 256 KB. */
const FHIR_PARSE_LIMIT = 64 * 1024 * 1024;

/**
 * Whether an uploaded .json file is a FHIR Bundle.
 *
 * The preview can't tell. headPreview reads a top-level object as the array
 * inside it, so a Bundle previews as its `entry` list and looks like ordinary
 * nested JSON. And a Bundle larger than the preview slice doesn't preview at
 * all. So this reads the file itself.
 */
export async function detectFhirBundleFile(file: Blob): Promise<boolean> {
	if (file.size <= FHIR_PARSE_LIMIT) {
		try {
			return isFhirBundle(JSON.parse(await file.text()));
		} catch {
			return false;
		}
	}
	// Too large to parse in the browser. A Bundle opens with an object, and its
	// top-level "resourceType" sits before the first "entry".
	const head = await file.slice(0, 256 * 1024).text();
	if (!/^\s*\{/.test(head)) return false;
	const entryAt = head.search(/"entry"\s*:/);
	const m = /"resourceType"\s*:\s*"Bundle"/.exec(head);
	return !!m && (entryAt === -1 || m.index < entryAt);
}

/** Resource types and counts in a parsed Bundle, for the panel's header. */
export function bundleResourceCounts(doc: unknown): Record<string, number> {
	const counts: Record<string, number> = {};
	const entries = (doc as { entry?: unknown })?.entry;
	if (!Array.isArray(entries)) return counts;
	for (const e of entries) {
		const rt = (e as { resource?: { resourceType?: unknown } })?.resource?.resourceType;
		if (typeof rt === "string") counts[rt] = (counts[rt] ?? 0) + 1;
	}
	return counts;
}

import type { ChatUpdate, ChatUpdateParams } from "@/types/privacyAssistantTypes";

/**
 * Work out what a batch of chat updates should do to the live form.
 *
 * Pure on purpose. This used to be an inline effect in KAnonymization that
 * called `form.change` as it went, reading `values` from the render closure, and
 * it had four defects that all presented to the user as "the chatbox does not
 * apply my changes":
 *
 *  1. Emptied techniques were left on screen. Moving the only suppressed column
 *     to hashing removed it from `suppress` but left "suppress" in `operations`,
 *     so the Suppression panel stayed, empty, forever.
 *  2. Two updates in one reply clobbered each other. Both read the same stale
 *     `values`, so the second wrote a target array computed before the first
 *     had been applied.
 *  3. Updates that arrived while the config step was unmounted were dropped
 *     silently. The chat panel is mounted globally, so a user can apply an
 *     update from anywhere; the effect's "how many have I processed" counter was
 *     a ref seeded to the current length on mount, which swallowed the backlog.
 *  4. Moving a column to `masking` produced a no-op. Masking needs character
 *     positions and nothing supplied them, so the column was listed as masked
 *     and passed through in the clear.
 *
 * Returning a plan instead of performing it makes all four testable, and lets
 * the caller write each field exactly once.
 */

/** Technique fields that hold a flat array of column names. */
export const SIMPLE_TECHNIQUE_FIELDS = [
	"suppress",
	"hashing_with_salt",
	"encrypt",
	"masking",
	"tokenization",
	"charcloak",
	"free_text_anonymization",
] as const;
export type SimpleTechniqueField = (typeof SIMPLE_TECHNIQUE_FIELDS)[number];

/** Chat action → the `operations` entry that makes its panel appear. */
export const ACTION_TO_OPERATION: Record<string, string> = {
	suppress: "suppress",
	hashing_with_salt: "hashing_with_salt",
	encrypt: "encrypt",
	masking: "masking",
	tokenization: "tokenization",
	charcloak: "charcloak",
	free_text_anonymization: "free_text_anonymization",
	quasi_categorical: "SKALD",
	quasi_numerical: "SKALD",
};

/**
 * Actions that mean "stop protecting this column here".
 *
 * `sensitive` is not a technique — it marks the attribute k-anonymity exists to
 * protect, and it is deliberately NOT generalised or removed. `skip` and `keep`
 * are the assistant's ways of saying leave it alone. All three remove the column
 * from wherever it is without putting it anywhere else.
 */
export const CLEARING_ACTIONS = [
	"sensitive",
	"skip",
	"keep",
	"none",
	// The LLM service's own words for "this column needs nothing".
	"ignore",
	"not_anonymized",
	"not_anonymised",
];

/**
 * The privacy service's action vocabulary, translated to ours.
 *
 * THIS WAS THE BUG behind "the chatbox does not move my column". The LLM is
 * instructed (services/ollama_classifier.py, `_CHAT_SYSTEM`) to emit one of:
 *
 *   suppress, hash, encrypt_fpe, encrypt_standard, charcloak, mask, tokenize,
 *   quasi_categorical, quasi_numerical, sensitive, ignore, free_text_anonymization
 *
 * Four of those are not what the form calls them. Ask it to "move Name to
 * hashing" and it correctly returns `{"new_action": "hash"}` — for which there
 * is no field, so Name was removed from `suppress` and put nowhere. The column
 * vanished and no panel appeared, which is exactly the reported symptom.
 *
 * Normalising here rather than at the service keeps one translation point and
 * works against both vocabularies, so neither side has to deploy first. The
 * service is free to switch to our names later — every one of them is accepted
 * unchanged below.
 */
const ACTION_ALIASES: Record<string, { action: string; params?: ChatUpdateParams }> = {
	hash: { action: "hashing_with_salt" },
	hashing: { action: "hashing_with_salt" },
	hash_with_salt: { action: "hashing_with_salt" },
	mask: { action: "masking" },
	tokenize: { action: "tokenization" },
	tokenise: { action: "tokenization" },
	// The service distinguishes the two encryption modes by action name; the form
	// carries one `encrypt` field plus a per-column format_preserving flag.
	encrypt_fpe: { action: "encrypt", params: { format_preserving: true } },
	encrypt_standard: { action: "encrypt", params: { format_preserving: false } },
	generalize: { action: "quasi_categorical" },
	generalise: { action: "quasi_categorical" },
	free_text: { action: "free_text_anonymization" },
};

/**
 * Resolve an update's action to a field name this app has, merging in any
 * parameters the alias implies. Unknown actions pass through untouched so the
 * planner can report them rather than guess.
 */
export function normaliseUpdate(update: ChatUpdate): ChatUpdate {
	const raw = (update.new_action ?? "").trim();
	const alias = ACTION_ALIASES[raw.toLowerCase()];
	if (!alias) return { ...update, new_action: raw };
	return {
		...update,
		new_action: alias.action,
		// An explicit param from the service wins over one the alias implies.
		params: { ...alias.params, ...(update.params ?? {}) },
	};
}

export interface OverridePlan {
	/** Field path suffix (relative to data_type) → new value. */
	fieldChanges: Record<string, unknown>;
	/** The full replacement `operations` array, or null when unchanged. */
	nextOperations: string[] | null;
	/** Actions that named no known technique — surfaced rather than swallowed. */
	unknownActions: { column: string; action: string }[];
	/** Columns moved to masking whose positions we had to invent. */
	seededMasking: string[];
}

/** DICOM/ISO dates are YYYYMMDD; masking 5-8 leaves the year and hides month+day. */
const DATE_MASK_POSITIONS = [5, 6, 7, 8];
const DEFAULT_MASK_CHAR = "*";

const isCompactDate = (value: unknown): boolean =>
	typeof value === "string" && /^(19|20)\d{6}$/.test(value.trim());

const isDelimitedDate = (value: unknown): boolean =>
	typeof value === "string" && /^\d{4}[-/]\d{2}[-/]\d{2}$/.test(value.trim());

/**
 * Character positions to mask for a column we were given none for.
 *
 * Never returns an empty list: an empty list is what produced defect 4, where a
 * column sat under `masking` and was written out untouched. A default the user
 * can see and adjust beats a silent pass-through, and the Masking panel shows
 * exactly which characters are covered.
 *
 * Dates get the month and day, keeping the year — the same coarsening the DICOM
 * profiles use. Anything else gets everything but its first and last two
 * characters, which is the shape most partial-masking conventions take
 * (`AB••••••YZ`) and is at least never a no-op.
 */
export function defaultMaskPositions(sampleValue: unknown): number[] {
	if (isCompactDate(sampleValue)) return [...DATE_MASK_POSITIONS];
	if (isDelimitedDate(sampleValue)) {
		// YYYY-MM-DD: positions 6,7 and 9,10 are the month and day digits.
		return [6, 7, 9, 10];
	}
	const text = sampleValue == null ? "" : String(sampleValue);
	const length = text.length;
	if (length <= 4) {
		// Too short to keep anything either side; mask the whole value.
		return Array.from({ length: Math.max(length, 1) }, (_, i) => i + 1);
	}
	const keep = 2;
	return Array.from({ length: length - keep * 2 }, (_, i) => i + keep + 1);
}

const asArray = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/**
 * Build the plan.
 *
 * @param slice        `values[data_type]` — the live technique fields.
 * @param operations   the live `operations` array.
 * @param updates      the batch to apply, in order.
 * @param sampleRow    one preview row, used only to size a masking default.
 */
export function planChatOverrides(
	slice: Record<string, unknown> | undefined,
	operations: unknown,
	updates: ChatUpdate[],
	sampleRow: Record<string, unknown> = {}
): OverridePlan {
	const plan: OverridePlan = {
		fieldChanges: {},
		nextOperations: null,
		unknownActions: [],
		seededMasking: [],
	};
	if (!updates.length) return plan;

	// A working copy every update reads and writes, so a batch composes instead
	// of each member racing the others against a stale snapshot (defect 2).
	const fields: Record<string, string[]> = {};
	SIMPLE_TECHNIQUE_FIELDS.forEach((field) => {
		fields[field] = asArray(slice?.[field]);
	});
	let quasi = asArray(slice?.quasi_identifiers);
	const maskingParams: Record<string, Record<string, unknown>> = {
		...((slice?.masking_params as Record<string, Record<string, unknown>>) ?? {}),
	};
	const encryptParams: Record<string, Record<string, unknown>> = {
		...((slice?.encrypt_params as Record<string, Record<string, unknown>>) ?? {}),
	};
	let maskingParamsTouched = false;
	let encryptParamsTouched = false;
	let quasiTouched = false;
	const touchedFields = new Set<SimpleTechniqueField>();

	updates.forEach((rawUpdate) => {
		const { column, new_action, params } = normaliseUpdate(rawUpdate);
		if (!column || !new_action) return;

		const isClearing = CLEARING_ACTIONS.includes(new_action);
		const isSimple = (SIMPLE_TECHNIQUE_FIELDS as readonly string[]).includes(new_action);
		const isQuasi = new_action === "quasi_categorical" || new_action === "quasi_numerical";

		if (!isClearing && !isSimple && !isQuasi) {
			// An action we have no field for. Recorded rather than dropped: the
			// alternative is a chat reply saying "done" and nothing happening.
			plan.unknownActions.push({ column, action: new_action });
			return;
		}

		// Take the column out of everywhere it currently is, including its own
		// target — re-adding below keeps ordering deterministic.
		SIMPLE_TECHNIQUE_FIELDS.forEach((field) => {
			if (fields[field].includes(column)) {
				fields[field] = fields[field].filter((c) => c !== column);
				touchedFields.add(field);
			}
		});
		if (quasi.includes(column) && !isQuasi) {
			quasi = quasi.filter((c) => c !== column);
			quasiTouched = true;
		}

		if (isSimple) {
			const field = new_action as SimpleTechniqueField;
			fields[field] = [...fields[field], column];
			touchedFields.add(field);

			if (field === "masking") {
				const existing = maskingParams[column] ?? {};
				const given = params?.characters_to_mask;
				const hasUsable =
					(Array.isArray(given) && given.length > 0) ||
					(Array.isArray(existing.characters_to_mask) &&
						(existing.characters_to_mask as number[]).length > 0);

				if (Array.isArray(given) && given.length > 0) {
					maskingParams[column] = {
						...existing,
						masking_char: params?.masking_char ?? existing.masking_char ?? DEFAULT_MASK_CHAR,
						characters_to_mask: given,
					};
					maskingParamsTouched = true;
				} else if (!hasUsable) {
					// Defect 4: masking with no positions masks nothing.
					maskingParams[column] = {
						...existing,
						masking_char: params?.masking_char ?? existing.masking_char ?? DEFAULT_MASK_CHAR,
						characters_to_mask: defaultMaskPositions(sampleRow[column]),
					};
					maskingParamsTouched = true;
					plan.seededMasking.push(column);
				} else if (params?.masking_char) {
					maskingParams[column] = { ...existing, masking_char: params.masking_char };
					maskingParamsTouched = true;
				}
			}

			if (field === "encrypt") {
				encryptParams[column] = {
					...(encryptParams[column] ?? {}),
					format_preserving: params?.format_preserving ?? Boolean(encryptParams[column]?.format_preserving),
				};
				encryptParamsTouched = true;
			}
		} else if (isQuasi) {
			if (!quasi.includes(column)) {
				quasi = [...quasi, column];
				quasiTouched = true;
			}
		}
		// isClearing: the removal above is the whole job.
	});

	touchedFields.forEach((field) => {
		plan.fieldChanges[field] = fields[field];
	});
	if (quasiTouched) {
		plan.fieldChanges.quasi_identifiers = quasi;
		// generalize mirrors quasi_identifiers everywhere else in the app.
		plan.fieldChanges.generalize = quasi;
	}
	if (maskingParamsTouched) plan.fieldChanges.masking_params = maskingParams;
	if (encryptParamsTouched) plan.fieldChanges.encrypt_params = encryptParams;

	// Operations: add what is now populated, drop what is now empty (defect 1).
	const current = asArray(operations);
	const next = new Set(current);

	SIMPLE_TECHNIQUE_FIELDS.forEach((field) => {
		const populated = fields[field].length > 0;
		if (populated) next.add(field);
		else if (touchedFields.has(field)) next.delete(field);
	});
	if (quasi.length > 0) next.add("SKALD");
	else if (quasiTouched) next.delete("SKALD");

	const nextList = current.filter((op) => next.has(op));
	next.forEach((op) => {
		if (!nextList.includes(op)) nextList.push(op);
	});

	const changed =
		nextList.length !== current.length || nextList.some((op, i) => op !== current[i]);
	plan.nextOperations = changed ? nextList : null;

	return plan;
}

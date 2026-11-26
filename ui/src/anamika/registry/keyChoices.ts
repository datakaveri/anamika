import type { ColumnKeyChoice } from "../jobFlow";
import type { KeyKind } from "../bundle/manifest";
import type { SavedKey } from "../ao/aoClient";

/** What the picker holds per column before it becomes a ColumnKeyChoice. */
export interface PickerState {
	mode: "job" | "saved" | "save-new";
	keyId?: string;
	name?: string;
}

export const DEFAULT_PICK: PickerState = { mode: "job" }; // "New key (this job only)"

/** Keys that can protect a column of this kind: same kind, and not revoked. */
export const usableKeys = (keys: SavedKey[], kind: KeyKind) =>
	keys.filter((k) => k.kind === kind && !k.revoked_at);

/**
 * Picker state -> choices. Returns an error string for the first incomplete
 * column, so the Run button can say why it is disabled rather than silently
 * falling back to a per-job key (which would break the reuse the user asked for).
 */
export function toChoices(
	columns: { column: string; table?: string; kind: KeyKind }[],
	state: Record<string, PickerState>,
	/** The registry's keys, to attach a saved vault key's vault_id to the choice. */
	saved?: SavedKey[]
): { choices: ColumnKeyChoice[]; error?: string } {
	const choices: ColumnKeyChoice[] = [];
	for (const c of columns) {
		const s = state[`${c.table ?? ""}\u0000${c.column}`] ?? DEFAULT_PICK;
		const base = { column: c.column, kind: c.kind, ...(c.table ? { table: c.table } : {}) };
		if (s.mode === "saved") {
			if (!s.keyId) return { choices, error: `Choose a saved key for "${c.column}".` };
			choices.push({ ...base, mode: "saved", keyId: s.keyId, ...(saved?.find((k) => k.key_id === s.keyId)?.vault_id ? { vaultId: saved.find((k) => k.key_id === s.keyId)!.vault_id } : {}) });
		} else if (s.mode === "save-new") {
			const name = (s.name ?? "").trim();
			if (!name) return { choices, error: `Name the key to save for "${c.column}".` };
			choices.push({ ...base, mode: "save-new", name });
		} else choices.push({ ...base, mode: "job" });
	}
	return { choices };
}

export const pickerKey = (c: { column: string; table?: string }) => `${c.table ?? ""}\u0000${c.column}`;

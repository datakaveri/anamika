/**
 * A column name made safe to use as one segment of a final-form field path.
 *
 * final-form reads `.` and `[ ]` in a field name as nesting, so
 * `form.change("ds.masking_params.a.b.masking_char", …)` writes to
 * `masking_params.a.b`, not to a key named "a.b". Per-column settings maps
 * (masking_params, encrypt_params, …) are keyed this way, which silently broke
 * for any CSV column with a dot in its name, and breaks for every nested JSON
 * path (`[].citizen_details.phone`).
 *
 * Percent-escaping only those characters, plus `%` itself so it round-trips,
 * leaves every ordinary column name unchanged: existing configs, saved sessions
 * and the assistant's output keep the keys they always had.
 */
export const fieldKey = (column: string): string =>
	column.replace(/[%.[\]]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

export const fromFieldKey = (key: string): string =>
	key.replace(/%(25|2E|5B|5D)/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

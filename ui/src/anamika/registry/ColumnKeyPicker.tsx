import { FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography } from "@mui/material";
import type { KeyKind } from "../bundle/manifest";
import type { SavedKey } from "../ao/aoClient";
import { DEFAULT_PICK, pickerKey, usableKeys, type PickerState } from "./keyChoices";

interface Props {
	columns: { column: string; table?: string; kind: KeyKind }[];
	savedKeys: SavedKey[];
	value: Record<string, PickerState>;
	onChange: (next: Record<string, PickerState>) => void;
}

/**
 * Per protected column: a fresh key for this job only (default; generated inside
 * the confidential VM, nothing to manage), a key saved earlier (same input then
 * gives the same output across jobs, e.g. the same registration number hashes
 * the same way), or a new key to save under a name for later jobs.
 */
const ColumnKeyPicker = ({ columns, savedKeys, value, onChange }: Props) => {
	const set = (k: string, s: PickerState) => onChange({ ...value, [k]: s });
	return (
		<Stack spacing={2}>
			{columns.map((c) => {
				const k = pickerKey(c);
				const s = value[k] ?? DEFAULT_PICK;
				const usable = usableKeys(savedKeys, c.kind);
				return (
					<Stack key={k} direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
						<Typography sx={{ minWidth: 180 }} fontWeight={600}>{c.column}</Typography>
						<FormControl size="small" sx={{ minWidth: 240 }}>
							<InputLabel id={`mode-${k}`}>Key</InputLabel>
							<Select
								labelId={`mode-${k}`} label="Key" value={s.mode}
								inputProps={{ "aria-label": `Key for ${c.column}` }}
								onChange={(e) => set(k, { mode: e.target.value as PickerState["mode"] })}
							>
								<MenuItem value="job">New key (this job only)</MenuItem>
								<MenuItem value="saved" disabled={!usable.length}>Use saved key{usable.length ? "" : " (none yet)"}</MenuItem>
								<MenuItem value="save-new">Save this key as…</MenuItem>
							</Select>
						</FormControl>
						{s.mode === "saved" && (
							<FormControl size="small" sx={{ minWidth: 220 }}>
								<InputLabel id={`saved-${k}`}>Saved key</InputLabel>
								<Select labelId={`saved-${k}`} label="Saved key" value={s.keyId ?? ""} onChange={(e) => set(k, { ...s, keyId: String(e.target.value) })}>
									{usable.map((u) => <MenuItem key={u.key_id} value={u.key_id}>{u.name}</MenuItem>)}
								</Select>
							</FormControl>
						)}
						{s.mode === "save-new" && (
							<TextField size="small" label="Name" value={s.name ?? ""} onChange={(e) => set(k, { ...s, name: e.target.value })} />
						)}
					</Stack>
				);
			})}
		</Stack>
	);
};

export default ColumnKeyPicker;

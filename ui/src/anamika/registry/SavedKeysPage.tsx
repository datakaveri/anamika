import { useCallback, useEffect, useMemo, useState } from "react";
import {
	Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Table,
	TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import { AoClient, type AuditEntry, type SavedKey, type Vault } from "../ao/aoClient";
import { ANAMIKA_AO_URL } from "@/environments/environments";
import { getStoredToken } from "@/utils/authStorage";
import { planInWorker } from "../prep/dataPrepClient";
import { uploadBundle } from "../transfer/uploadClient";
import { saveJobSecrets, submitJob } from "../jobFlow";

const when = (s?: string | null) => (s ? new Date(s).toLocaleString() : "—");

/** Process-wide client; the token is read per request so a refreshed login is picked up. */
export const makeAoClient = () => new AoClient({ baseUrl: ANAMIKA_AO_URL, getToken: () => getStoredToken() });

/**
 * Saved keys and vaults: what you have registered, what used it (the audit),
 * and a reversal request for vaults you own. Key material is generated in this
 * browser and sent wrapped to the attested AO; nothing here ever receives it
 * back, only metadata.
 */
const SavedKeysPage = () => {
	const ao = useMemo(makeAoClient, []);
	const [keys, setKeys] = useState<SavedKey[]>([]);
	const [vaults, setVaults] = useState<Vault[]>([]);
	const [audit, setAudit] = useState<AuditEntry[]>([]);
	const [err, setErr] = useState<string | null>(null);
	const [note, setNote] = useState<string | null>(null);
	const [reverse, setReverse] = useState<Vault | null>(null);

	const load = useCallback(async () => {
		try {
			const [k, v, a] = await Promise.all([ao.listKeys(), ao.listVaults(), ao.keyAudit()]);
			setKeys(k); setVaults(v); setAudit(a); setErr(null);
		} catch (e) {
			setErr(e instanceof Error ? e.message : String(e));
		}
	}, [ao]);
	useEffect(() => { void load(); }, [load]);

	const revoke = async (k: SavedKey) => {
		if (!window.confirm(`Revoke "${k.name}"? Past outputs are unaffected; new jobs can no longer use it.`)) return;
		try { await ao.deleteKey(k.key_id); await load(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
	};

	return (
		<Box sx={{ p: 3, maxWidth: 1100, mx: "auto" }}>
			<Typography variant="h4" gutterBottom>Saved keys and vaults</Typography>
			{err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
			{note && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNote(null)}>{note}</Alert>}

			<Typography variant="h6" sx={{ mt: 2 }}>Keys</Typography>
			<Table size="small" aria-label="Saved keys">
				<TableHead><TableRow><TableCell>Name</TableCell><TableCell>Kind</TableCell><TableCell>Column</TableCell><TableCell>Created</TableCell><TableCell>Last used</TableCell><TableCell /></TableRow></TableHead>
				<TableBody>
					{keys.map((k) => (
						<TableRow key={k.key_id}>
							<TableCell>{k.name}</TableCell><TableCell>{k.kind}</TableCell><TableCell>{k.column_hint ?? "—"}</TableCell>
							<TableCell>{when(k.created_at)}</TableCell><TableCell>{when(k.last_used_at)}</TableCell>
							<TableCell>{k.revoked_at ? <Chip size="small" label="revoked" /> : <Button size="small" color="error" onClick={() => revoke(k)}>Revoke</Button>}</TableCell>
						</TableRow>
					))}
					{!keys.length && <TableRow><TableCell colSpan={6}>No saved keys yet. Choose "Save this key as…" on a protected column to create one.</TableCell></TableRow>}
				</TableBody>
			</Table>

			<Typography variant="h6" sx={{ mt: 4 }}>Token vaults</Typography>
			<Table size="small" aria-label="Token vaults">
				<TableHead><TableRow><TableCell>Name</TableCell><TableCell>Column</TableCell><TableCell>Version</TableCell><TableCell>State</TableCell><TableCell /></TableRow></TableHead>
				<TableBody>
					{vaults.map((v) => (
						<TableRow key={v.vault_id}>
							<TableCell>{v.name}</TableCell><TableCell>{v.column_hint}</TableCell><TableCell>v{v.version}</TableCell>
							<TableCell>{v.locked_by_job ? `locked by job ${v.locked_by_job}` : "idle"}</TableCell>
							<TableCell><Button size="small" disabled={!!v.locked_by_job} onClick={() => setReverse(v)}>Request reversal</Button></TableCell>
						</TableRow>
					))}
					{!vaults.length && <TableRow><TableCell colSpan={5}>No vaults.</TableCell></TableRow>}
				</TableBody>
			</Table>

			<Typography variant="h6" sx={{ mt: 4 }}>Audit</Typography>
			<Table size="small" aria-label="Audit">
				<TableHead><TableRow><TableCell>When</TableCell><TableCell>Action</TableCell><TableCell>Key or vault</TableCell><TableCell>Job</TableCell></TableRow></TableHead>
				<TableBody>
					{audit.map((a, i) => <TableRow key={i}><TableCell>{when(a.at)}</TableCell><TableCell>{a.action}</TableCell><TableCell>{a.key_id}</TableCell><TableCell>{a.job_id || "—"}</TableCell></TableRow>)}
					{!audit.length && <TableRow><TableCell colSpan={4}>Nothing has used your keys yet.</TableCell></TableRow>}
				</TableBody>
			</Table>

			{reverse && <ReversalDialog ao={ao} vault={reverse} onClose={() => setReverse(null)} onStarted={(id) => { setReverse(null); setNote(`Reversal job ${id} started. Open it under Anamika jobs to download the result.`); void load(); }} />}
		</Box>
	);
};

/**
 * Reversal (detokenize) for the vault's owner: upload the tokenised file; the
 * confidential VM maps tokens back using the vault; the result is encrypted for
 * you like any other output. The AO checks ownership (403 otherwise).
 */
const ReversalDialog = ({ ao, vault, onClose, onStarted }: { ao: AoClient; vault: Vault; onClose: () => void; onStarted: (jobId: string) => void }) => {
	const [file, setFile] = useState<File | null>(null);
	const [column, setColumn] = useState(vault.column_hint);
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState<string | null>(null);

	const run = async () => {
		if (!file) return;
		setBusy(true); setErr(null);
		try {
			const { input, plan } = await planInWorker([file]);
			const sub = await submitJob({
				ao, input, plan, application: "detokenize", config: { detokenize: { column } },
				vaults: [{ slot: "key-00", vault_id: vault.vault_id, column, mode: "read", base_version: vault.version }],
				createJob: (r) => ao.detokenize(vault.vault_id, r),
				upload: (a) => uploadBundle(a).promise,
			});
			await saveJobSecrets(sub);
			onStarted(sub.jobId);
		} catch (e) {
			setErr(e instanceof Error ? e.message : String(e));
			setBusy(false);
		}
	};

	return (
		<Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
			<DialogTitle>Reverse tokens from "{vault.name}"</DialogTitle>
			<DialogContent>
				<Stack spacing={2} sx={{ mt: 1 }}>
					<Typography variant="body2">Upload a file containing tokens from this vault. Only the vault's owner can do this, and the request is recorded in the audit. The vault key is released to the job by the orchestrator; it is not sent from here.</Typography>
					<Button component="label" variant="outlined">{file ? file.name : "Choose file"}<input hidden type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Button>
					<TextField size="small" label="Tokenised column" value={column} onChange={(e) => setColumn(e.target.value)} />
					{err && <Alert severity="error">{err}</Alert>}
				</Stack>
			</DialogContent>
			<DialogActions><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="contained" onClick={run} disabled={busy || !file || !column}>Request reversal</Button></DialogActions>
		</Dialog>
	);
};

export default SavedKeysPage;

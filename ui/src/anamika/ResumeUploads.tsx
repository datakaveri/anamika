import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, LinearProgress, Stack, Typography } from "@mui/material";
import type { AoClient } from "./ao/aoClient";
import { resumeUpload, saveJobSecrets, type SubmittedJob } from "./jobFlow";
import { planInWorker, planWizardInWorker } from "./prep/dataPrepClient";
import { collectFolder } from "@/utils/folderBundle";
import { uploadBundle } from "./transfer/uploadClient";
import { idbProgressStore, type UploadRecord } from "./transfer/uploadProgress";

/** The same classification the wizard used, applied to the re-selected files. */
async function replanLikeWizard(rec: UploadRecord, picked: File[]) {
	const { app, format } = rec.prep!;
	if (!rec.folder) return planWizardInWorker({ app, format, file: picked[0] });
	const sel = await collectFolder(picked.map((file) => ({ file, relativePath: file.webkitRelativePath || file.name })), [format]);
	return planWizardInWorker({ app, format, folder: true, folderEntries: sel.entries });
}

/**
 * Uploads that a reload, a crash or a dropped connection left unfinished.
 *
 * The browser keeps no data, only progress, so the user selects the same
 * files again. They are re-read and fingerprinted, refused unless they match
 * what was being uploaded, and only the blocks Blob does not hold are sent.
 */
const ResumeUploads = ({ ao, onResumed }: { ao: AoClient; onResumed?: (s: SubmittedJob, rec: UploadRecord) => void }) => {
	const [records, setRecords] = useState<UploadRecord[]>([]);
	const [busy, setBusy] = useState<string | null>(null);
	const [pct, setPct] = useState<number | null>(null);
	const [msg, setMsg] = useState<{ sev: "error" | "success"; text: string } | null>(null);
	const target = useRef<UploadRecord | null>(null);
	const fileInput = useRef<HTMLInputElement | null>(null);

	const refresh = useCallback(() => { idbProgressStore.list().then(setRecords).catch(() => setRecords([])); }, []);
	useEffect(refresh, [refresh]);

	const run = async (rec: UploadRecord, picked: File[]) => {
		setMsg(null); setBusy(rec.jobId); setPct(null);
		try {
			const { input, plan } = rec.prep ? await replanLikeWizard(rec, picked) : await planInWorker(picked, { folder: rec.folder });
			const done = await resumeUpload({
				ao, record: rec, input, plan,
				upload: (a) => uploadBundle(a, (d, t) => setPct(Math.round((100 * d) / t)), a.onObject).promise,
			});
			await saveJobSecrets(done);
			setMsg({ sev: "success", text: `Job ${rec.jobId} is uploaded and queued.` });
			onResumed?.(done, rec);
		} catch (e) { setMsg({ sev: "error", text: e instanceof Error ? e.message : String(e) }); }
		setBusy(null); setPct(null); refresh();
	};

	const discard = async (rec: UploadRecord) => {
		// The job is still in CREATED on the AO; deleting it frees its quota and staging objects.
		await ao.deleteJob(rec.jobId).catch(() => undefined);
		await idbProgressStore.delete(rec.jobId).catch(() => undefined);
		refresh();
	};

	if (!records.length && !msg) return null;
	return (
		<Box sx={{ mt: 3 }}>
			{records.length > 0 && <Typography variant="h6">Interrupted uploads</Typography>}
			{msg && <Alert severity={msg.sev} sx={{ my: 1 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}
			<input
				ref={fileInput}
				type="file" multiple hidden
				onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; if (f.length && target.current) void run(target.current, f); }}
			/>
			{records.map((r) => {
				const done = Object.values(r.objects).filter((o) => o.committed).length;
				return (
					<Stack key={r.jobId} direction="row" spacing={1} alignItems="center" sx={{ py: 0.5 }}>
						<Typography variant="body2" sx={{ fontFamily: "monospace" }}>{r.jobId}</Typography>
						<Typography variant="body2">{r.label}{r.folder ? " (folder)" : ""}: {done} of {r.manifest.part_count + 1} objects complete</Typography>
						<Button size="small" disabled={busy !== null} onClick={() => { target.current = r; fileInput.current?.toggleAttribute("webkitdirectory", r.folder); fileInput.current?.click(); }}>Resume</Button>
						<Button size="small" color="inherit" disabled={busy !== null} onClick={() => void discard(r)}>Discard</Button>
					</Stack>
				);
			})}
			{busy && <Box sx={{ mt: 1 }}><Typography variant="body2">Resuming {busy}…</Typography><LinearProgress variant={pct === null ? "indeterminate" : "determinate"} value={pct ?? 0} /></Box>}
		</Box>
	);
};

export default ResumeUploads;

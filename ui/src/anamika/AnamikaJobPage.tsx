import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	Alert, Box, Button, Checkbox, Chip, FormControl, FormControlLabel, InputLabel, LinearProgress,
	MenuItem, Select, Stack, TextField, Typography,
} from "@mui/material";
import { Link } from "react-router-dom";
import { ALL_APPLICATIONS, anamikaApps, isConfidentialApp, NOT_CONFIDENTIAL_NOTICE } from "./anamikaConfig";
import { makeAoClient } from "./ao/makeAoClient";
import ColumnKeyPicker from "./registry/ColumnKeyPicker";
import ExploreKGrid from "./registry/ExploreKGrid";
import ResumeUploads from "./ResumeUploads";
import { toChoices, type PickerState } from "./registry/keyChoices";
import { planInWorker } from "./prep/dataPrepClient";
import { uploadBundle, type BundleUpload } from "./transfer/uploadClient";
import { describeJobOutcome, describeOutcome } from "./bundle/bundleSummary";
import { downloadInWorker } from "./transfer/downloadClient";
import { loadJobSecrets, saveJobSecrets, submitJob, type SubmittedJob } from "./jobFlow";
import type { Job, SavedKey } from "./ao/aoClient";
import type { PrepInput, PrepPlan } from "./prep/bundlePrep";
import type { ApplicationId } from "./bundle/manifest";
import { saveBlob } from "@/components/ReusableComponents/DatasetUploadWorker/datasetUploadClient";

type Stage = "idle" | "preparing" | "creating" | "attesting" | "uploading" | "confirming";
const STAGE_TEXT: Record<Stage, string> = {
	idle: "", preparing: "Splitting and fingerprinting your data in this browser…",
	creating: "Creating the job…", attesting: "Checking the orchestrator's attestation, then sending it the key…",
	uploading: "Encrypting and uploading to storage…", confirming: "Confirming the upload…",
};
const ACTIVE: Job["state"][] = ["CREATED", "KEY_STORED", "PLANNING", "RUNNING", "AWAITING_APPROVAL"];

/**
 * Run a job on the confidential-compute path (flow A). Everything sensitive
 * happens in this page's workers: your data is encrypted here, the key goes
 * only to an orchestrator whose attestation was verified, and the result is
 * decrypted here. The orchestrator handles keys and scheduling, never data.
 */
const AnamikaJobPage = () => {
	const ao = useMemo(makeAoClient, []);
	const apps = anamikaApps();
	const [app, setApp] = useState<ApplicationId>(apps[0] ?? "kanon");
	const [files, setFiles] = useState<File[]>([]);
	const [folder, setFolder] = useState(false);
	const [configText, setConfigText] = useState("{}");
	const [plan, setPlan] = useState<{ input: PrepInput; plan: PrepPlan } | null>(null);
	const [protectedCols, setProtectedCols] = useState<string[]>([]);
	const [picks, setPicks] = useState<Record<string, PickerState>>({});
	const [saved, setSaved] = useState<SavedKey[]>([]);
	const [exploreK, setExploreK] = useState(false);
	const [stage, setStage] = useState<Stage>("idle");
	const [progress, setProgress] = useState<number | null>(null);
	const [err, setErr] = useState<string | null>(null);
	const [job, setJob] = useState<Job | null>(null);
	const [secrets, setSecrets] = useState<SubmittedJob | null>(null);
	const [dl, setDl] = useState<string | null>(null);
	const [failures, setFailures] = useState<{ path: string; error_code: string }[]>([]);
	const upload = useRef<BundleUpload | null>(null);

	useEffect(() => { ao.listKeys().then(setSaved).catch(() => setSaved([])); }, [ao]);

	const header = plan?.plan.tables?.[0]?.header ?? [];
	const columns = protectedCols.map((c) => ({ column: c, table: plan?.plan.tables?.[0]?.name, kind: "hmac_salt" as const }));

	// Poll until the job needs the user or has ended.
	useEffect(() => {
		if (!job || !ACTIVE.includes(job.state) || job.state === "AWAITING_APPROVAL") return;
		const t = setInterval(async () => {
			try { setJob(await ao.getJob(job.job_id)); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
		}, 3000);
		return () => clearInterval(t);
	}, [ao, job]);

	const prepare = useCallback(async (picked: File[], asFolder: boolean) => {
		setFiles(picked); setPlan(null); setErr(null); setStage("preparing"); setProgress(0);
		try {
			setPlan(await planInWorker(picked, { folder: asFolder, onProgress: setProgress }));
		} catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
		setStage("idle"); setProgress(null);
	}, []);

	const start = async () => {
		if (!plan) return;
		setErr(null);
		let config: Record<string, unknown>;
		try { config = JSON.parse(configText || "{}"); } catch { return setErr("The configuration is not valid JSON."); }
		const { choices, error } = toChoices(columns, picks, saved);
		if (error) return setErr(error);
		try {
			const sub = await submitJob({
				ao, ...plan, application: app, config, columnKeys: choices, exploreK: exploreK && app === "kanon",
				onStage: (s) => { setStage(s); setProgress(null); },
				label: files.length === 1 ? files[0].name : `${files.length} files`, folder,
				upload: (a) => { upload.current = uploadBundle(a, (d, t) => setProgress(Math.round((100 * d) / t)), a.onObject); return upload.current.promise; },
			});
			await saveJobSecrets(sub);
			setSecrets(sub);
			setJob(await ao.getJob(sub.jobId));
		} catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
		setStage("idle"); setProgress(null);
	};

	const open = async (j: Job) => {
		setJob(j); setDl(null); setFailures([]);
		setSecrets((await loadJobSecrets(j.job_id)) ?? null);
	};

	const download = async () => {
		if (!job || !secrets) return;
		setErr(null); setDl("Downloading and decrypting…");
		try {
			const { download_url } = await ao.download(job.job_id);
			const r = await downloadInWorker({ downloadUrl: download_url, jobId: job.job_id, manifest: secrets.manifest, keys: secrets.keys }, (d, t) => setDl(`Decrypting part ${d} of ${t}…`));
			setFailures(r.failures);
			if (r.blob) saveBlob(r.blob, r.filename);
			setDl(r.blob ? "Saved." : "The job produced no output.");
		} catch (e) { setErr(e instanceof Error ? e.message : String(e)); setDl(null); }
	};

	if (!apps.length) {
		return <Box sx={{ p: 3 }}><Alert severity="info">No application is enabled for confidential compute in this build.</Alert></Box>;
	}
	const busy = stage !== "idle";

	return (
		<Box sx={{ p: 3, maxWidth: 900, mx: "auto" }}>
			<Typography variant="h4" gutterBottom>Confidential compute</Typography>
			<Typography variant="body2" sx={{ mb: 2 }}>
				Your data is encrypted in this browser before it leaves. The orchestrator only brokers keys and scheduling.{" "}
				<Link to="/anamika/keys">Saved keys and vaults</Link>{" · "}
				<Link to="/anamika/packed">Data already in your storage</Link>
			</Typography>
			{!isConfidentialApp(app) && <Alert severity="warning" sx={{ mb: 2 }}>{NOT_CONFIDENTIAL_NOTICE}</Alert>}
			{err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}

			<Stack spacing={2}>
				<FormControl size="small" sx={{ maxWidth: 320 }}>
					<InputLabel id="app">Application</InputLabel>
					<Select labelId="app" label="Application" value={app} disabled={busy} onChange={(e) => setApp(e.target.value as ApplicationId)}>
						{ALL_APPLICATIONS.filter((a) => apps.includes(a.id)).map((a) => <MenuItem key={a.id} value={a.id}>{a.label}</MenuItem>)}
					</Select>
				</FormControl>
				<Stack direction="row" spacing={1}>
					<Button component="label" variant="outlined" disabled={busy}>Choose files<input hidden type="file" multiple onChange={(e) => { setFolder(false); void prepare(Array.from(e.target.files ?? []), false); }} /></Button>
					<Button component="label" variant="outlined" disabled={busy}>Choose folder
						<input hidden type="file" {...({ webkitdirectory: "" } as object)} onChange={(e) => { setFolder(true); void prepare(Array.from(e.target.files ?? []), true); }} />
					</Button>
					{files.length > 0 && <Chip label={folder ? `${files.length} files in folder` : files.map((f) => f.name).join(", ")} />}
				</Stack>
				{plan && <Alert severity="success">Prepared {plan.plan.partCount} encrypted-ready part(s){plan.plan.rowCount !== undefined ? `, ${plan.plan.rowCount} rows` : ""}.</Alert>}

				{plan && header.length > 0 && (
					<Box>
						<Typography variant="subtitle1">Columns to protect with a key</Typography>
						<Stack direction="row" flexWrap="wrap">
							{header.map((h) => (
								<FormControlLabel key={h} label={h} control={<Checkbox size="small" checked={protectedCols.includes(h)} onChange={(e) => setProtectedCols(e.target.checked ? [...protectedCols, h] : protectedCols.filter((x) => x !== h))} />} />
							))}
						</Stack>
						{columns.length > 0 && <Box sx={{ mt: 1 }}><ColumnKeyPicker columns={columns} savedKeys={saved} value={picks} onChange={setPicks} /></Box>}
					</Box>
				)}

				<TextField label="Application configuration (JSON)" multiline minRows={4} value={configText} onChange={(e) => setConfigText(e.target.value)} disabled={busy} inputProps={{ style: { fontFamily: "monospace" } }} />
				{app === "kanon" && <FormControlLabel label="Explore k first (run the parameter grid, then choose)" control={<Checkbox checked={exploreK} onChange={(e) => setExploreK(e.target.checked)} />} />}
				<Box>
					<Button variant="contained" onClick={start} disabled={busy || !plan}>Encrypt and run</Button>
					{stage === "uploading" && <Button sx={{ ml: 1 }} onClick={() => upload.current?.cancel()}>Cancel upload</Button>}
				</Box>
				{busy && <Box><Typography variant="body2">{STAGE_TEXT[stage]}</Typography><LinearProgress variant={progress === null ? "indeterminate" : "determinate"} value={progress ?? 0} /></Box>}
			</Stack>

			{job && (
				<Box sx={{ mt: 4 }}>
					<Typography variant="h6">Job {job.job_id}</Typography>
					<Stack direction="row" spacing={1} sx={{ my: 1 }}>
						<Chip label={job.state} color={job.state === "SUCCEEDED" ? "success" : job.state === "FAILED" ? "error" : "default"} />
						<Chip label={job.confidential ? "confidential compute" : "not confidential compute"} color={job.confidential ? "primary" : "warning"} variant="outlined" />
						{job.engine && <Chip label={job.engine} variant="outlined" />}
					</Stack>
					{(job.state === "FAILED" || job.error_code) && <Alert severity={job.error_code === "PARTIAL_FAILURE" ? "warning" : "error"}>{describeJobOutcome(job.error_code, secrets?.manifest)}</Alert>}
					{job.state === "AWAITING_APPROVAL" && secrets && <ExploreKGrid ao={ao} jobId={job.job_id} summaryKey={secrets.keys.summary} onApproved={async () => setJob(await ao.getJob(job.job_id))} />}
					{job.state === "AWAITING_APPROVAL" && !secrets && <Alert severity="warning">The keys for this job are not in this browser, so its grid cannot be opened here.</Alert>}
					{(job.state === "SUCCEEDED" || job.error_code === "PARTIAL_FAILURE") && (secrets
						? <Button variant="contained" onClick={download}>Download and decrypt</Button>
						: <Alert severity="warning">The keys for this job are not in this browser, so its output cannot be decrypted here.</Alert>)}
					{dl && <Typography variant="body2" sx={{ mt: 1 }}>{dl}</Typography>}
					{failures.length > 0 && (
						<Alert severity="warning" sx={{ mt: 1 }}>
							{failures.length} file(s) could not be processed:
							<ul style={{ margin: 0 }}>{failures.map((x) => <li key={x.path}>{x.path}: {describeOutcome(x.error_code)}</li>)}</ul>
						</Alert>
					)}
				</Box>
			)}

			<ResumeUploads ao={ao} onResumed={async (s) => { setSecrets(s); setJob(await ao.getJob(s.jobId)); }} />
			<RecentJobs ao={ao} onOpen={open} />
		</Box>
	);
};

const RecentJobs = ({ ao, onOpen }: { ao: ReturnType<typeof makeAoClient>; onOpen: (j: Job) => void }) => {
	const [jobs, setJobs] = useState<Job[]>([]);
	useEffect(() => { ao.listJobs(20).then(setJobs).catch(() => setJobs([])); }, [ao]);
	if (!jobs.length) return null;
	return (
		<Box sx={{ mt: 4 }}>
			<Typography variant="h6">Recent jobs</Typography>
			{jobs.map((j) => (
				<Stack key={j.job_id} direction="row" spacing={1} alignItems="center" sx={{ py: 0.5 }}>
					<Typography variant="body2" sx={{ fontFamily: "monospace" }}>{j.job_id}</Typography>
					<Typography variant="body2">{j.application}</Typography>
					<Chip size="small" label={j.state} />
					{!j.confidential && <Chip size="small" color="warning" label="not confidential compute" />}
					<Button size="small" onClick={() => onOpen(j)}>Open</Button>
				</Stack>
			))}
		</Box>
	);
};

export default AnamikaJobPage;

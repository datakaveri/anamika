import { useEffect, useMemo, useRef, useState } from "react";
import {
	Alert, Box, Button, Chip, FormControl, FormControlLabel, InputLabel, MenuItem, Select, Stack, TextField, Typography, Checkbox,
} from "@mui/material";
import { Link } from "react-router-dom";
import { ALL_APPLICATIONS, anamikaApps, isConfidentialApp, NOT_CONFIDENTIAL_NOTICE } from "../anamikaConfig";
import { makeAoClient } from "../ao/makeAoClient";
import type { AoClient } from "../ao/aoClient";
import ExploreKGrid from "../registry/ExploreKGrid";
import { deriveBundleKeys } from "../bundle/bundleCrypto";
import { describeOutcome } from "../bundle/bundleSummary";
import type { Job, JobRequest } from "../ao/aoClient";
import type { ApplicationId } from "../bundle/manifest";
import {
	buildFlowBRequest, flowBProblems, KEY_REF_EXPLAINER, keyRefShape, keyRefWarning, parseKeyFile, suggestJobId, type FlowBForm,
} from "./flowB";

const ACTIVE: Job["state"][] = ["CREATED", "KEY_STORED", "PLANNING", "RUNNING"];
const DATA_TYPES: NonNullable<JobRequest["data_type"]>[] = ["csv", "xlsx", "json", "ndjson", "dicom", "image", "pdf", "docx", "fhir"];

/**
 * Flow B: run a job on data you already packed into your own Blob container with
 * `anamika-bundle pack`. This page sends a request that says where the data and
 * the key are. Nothing is encrypted or uploaded here, and K_user, if you load
 * it to open a result, is read in this tab and used locally only.
 */
/** `ao` and `apps` are for tests; the route renders the page with neither. */
const FlowBPage = ({ ao: aoProp, apps: appsProp }: { ao?: Pick<AoClient, "createJob" | "getJob" | "download" | "grid" | "approve">; apps?: ApplicationId[] } = {}) => {
	const ao = useMemo(() => aoProp ?? makeAoClient(), [aoProp]);
	const apps = appsProp ?? anamikaApps();
	const [form, setForm] = useState<FlowBForm>({ application: apps[0] ?? "kanon", jobId: "", uri: "", keyRef: "" });
	const [touched, setTouched] = useState(false);
	const [err, setErr] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [job, setJob] = useState<Job | null>(null);
	const [outputUri, setOutputUri] = useState<string | undefined>();
	// Derived, non-extractable handles only; the 32 raw bytes are zeroed right after derivation.
	const [keys, setKeys] = useState<{ output: CryptoKey; summary: CryptoKey } | null>(null);
	const [keyNote, setKeyNote] = useState<string | null>(null);
	const [dl, setDl] = useState<string | null>(null);
	const [failures, setFailures] = useState<{ path: string; error_code: string }[]>([]);
	const keyInput = useRef<HTMLInputElement | null>(null);

	const set = <K extends keyof FlowBForm>(k: K, v: FlowBForm[K]) => setForm((f) => ({ ...f, [k]: v }));
	const problems = flowBProblems(form);
	const problemFor = (f: keyof FlowBForm) => (touched ? problems.find((p) => p.field === f)?.message : undefined);
	const warning = keyRefWarning(form.keyRef);

	useEffect(() => {
		if (!job || !ACTIVE.includes(job.state)) return;
		const t = setInterval(async () => {
			try { setJob(await ao.getJob(job.job_id)); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
		}, 3000);
		return () => clearInterval(t);
	}, [ao, job]);

	const submit = async () => {
		setTouched(true);
		if (problems.length) return;
		setErr(null); setBusy(true);
		try {
			const created = await ao.createJob(buildFlowBRequest(form));
			setOutputUri(form.outputUri?.trim() || undefined);
			setJob(await ao.getJob(created.job_id));
		} catch (e) {
			// 409 here means the id is already used by another job; say that rather than the bare status.
			setErr(e instanceof Error ? e.message : String(e));
		}
		setBusy(false);
	};

	const loadKey = async (f: File) => {
		setKeyNote(null);
		let k: Uint8Array | null = null;
		try {
			k = parseKeyFile(new Uint8Array(await f.arrayBuffer()));
			const d = await deriveBundleKeys(k);
			setKeys({ output: d.output, summary: d.summary });
			setKeyNote("Key loaded in this tab. It was not sent anywhere.");
		} catch (e) { setKeys(null); setKeyNote(e instanceof Error ? e.message : String(e)); }
		finally { k?.fill(0); }
	};

	const download = async () => {
		if (!job || !keys) return;
		setErr(null); setDl("Downloading and decrypting…"); setFailures([]);
		try {
			const { download_url } = await ao.download(job.job_id);
			// No manifest: it was packed by the owner and never reached this browser. Only the
			// output layout (from the encrypted summary) decides the file shape.
			// Loaded on demand: both pull in Web Workers, which the page itself does not need to render.
			const { downloadInWorker } = await import("../transfer/downloadClient");
			const { saveBlob } = await import("@/components/ReusableComponents/DatasetUploadWorker/datasetUploadClient");
			const r = await downloadInWorker({ downloadUrl: download_url, jobId: job.job_id, keys }, (d, t) => setDl(`Decrypting part ${d} of ${t}…`));
			setFailures(r.failures);
			if (r.blob) saveBlob(r.blob, r.filename);
			setDl(r.blob ? "Saved." : "The job produced no output.");
		} catch (e) { setErr(e instanceof Error ? e.message : String(e)); setDl(null); }
	};

	if (!apps.length) return <Box sx={{ p: 3 }}><Alert severity="info">No application is enabled for confidential compute in this build.</Alert></Box>;
	const done = job && (job.state === "SUCCEEDED" || job.error_code === "PARTIAL_FAILURE");

	return (
		<Box sx={{ p: 3, maxWidth: 900, mx: "auto" }}>
			<Typography variant="h4" gutterBottom>Run on data already in your storage</Typography>
			<Typography variant="body2" sx={{ mb: 2 }}>
				For data you packed with <code>anamika-bundle pack</code> into your own Blob container. Nothing is uploaded from this page.{" "}
				<Link to="/anamika">Upload from this browser instead</Link>
			</Typography>
			{!isConfidentialApp(form.application) && <Alert severity="warning" sx={{ mb: 2 }}>{NOT_CONFIDENTIAL_NOTICE}</Alert>}
			{err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}

			<Stack spacing={2}>
				<FormControl size="small" sx={{ maxWidth: 320 }}>
					<InputLabel id="b-app">Application</InputLabel>
					<Select labelId="b-app" label="Application" value={form.application} onChange={(e) => set("application", e.target.value as ApplicationId)}>
						{ALL_APPLICATIONS.filter((a) => apps.includes(a.id)).map((a) => <MenuItem key={a.id} value={a.id}>{a.label}</MenuItem>)}
					</Select>
				</FormControl>
				<FormControl size="small" sx={{ maxWidth: 320 }}>
					<InputLabel id="b-dt">Data type (optional)</InputLabel>
					<Select labelId="b-dt" label="Data type (optional)" value={form.dataType ?? ""} onChange={(e) => set("dataType", (e.target.value || undefined) as FlowBForm["dataType"])}>
						<MenuItem value="">Not stated</MenuItem>
						{DATA_TYPES.map((d) => <MenuItem key={d} value={d}>{d}</MenuItem>)}
					</Select>
				</FormControl>
				<Stack direction="row" spacing={1} alignItems="flex-start">
					<TextField
						label="Job id" size="small" required value={form.jobId} onChange={(e) => set("jobId", e.target.value)}
						error={!!problemFor("jobId")} helperText={problemFor("jobId") ?? "Must equal the id used with `anamika-bundle pack --job`: every packed object is bound to it."}
						inputProps={{ style: { fontFamily: "monospace" }, "aria-label": "Job id" }} sx={{ flex: 1 }}
					/>
					<Button size="small" onClick={() => set("jobId", suggestJobId())}>Suggest an id</Button>
				</Stack>
				<TextField
					label="Source location" size="small" required value={form.uri} onChange={(e) => set("uri", e.target.value)}
					error={!!problemFor("uri")} helperText={problemFor("uri") ?? "The folder holding manifest.enc and part-NNNNN.enc, e.g. https://account.blob.core.windows.net/container/2026-11/"}
					inputProps={{ "aria-label": "Source location" }}
				/>
				<TextField
					label="Key reference" size="small" required value={form.keyRef} onChange={(e) => set("keyRef", e.target.value)}
					error={!!problemFor("keyRef")} helperText={problemFor("keyRef") ?? KEY_REF_EXPLAINER}
					inputProps={{ "aria-label": "Key reference" }}
				/>
				{form.keyRef && keyRefShape(form.keyRef) && (
					<Chip size="small" sx={{ alignSelf: "flex-start" }} variant="outlined"
						label={keyRefShape(form.keyRef) === "key" ? "Secure Key Release (attestation-bound)" : "Secret read (identity-bound)"} />
				)}
				{warning && <Alert severity="info">{warning}</Alert>}
				<TextField
					label="Storage credential reference (optional)" size="small" value={form.credentialRef ?? ""} onChange={(e) => set("credentialRef", e.target.value)}
					helperText="The name of a credential you registered, never the credential itself. Leave empty if the container is publicly readable: every object in it is encrypted."
					inputProps={{ "aria-label": "Credential reference" }}
				/>
				<TextField
					label="Output location (optional)" size="small" value={form.outputUri ?? ""} onChange={(e) => set("outputUri", e.target.value)}
					error={!!problemFor("outputUri")} helperText={problemFor("outputUri") ?? "Empty: the result stays in our staging area and you download it here. Set: it is written to your container instead."}
					inputProps={{ "aria-label": "Output location" }}
				/>
				{form.application === "kanon" && <FormControlLabel label="Explore k first (run the parameter grid, then choose)" control={<Checkbox checked={!!form.exploreK} onChange={(e) => set("exploreK", e.target.checked)} />} />}
				<Box><Button variant="contained" onClick={submit} disabled={busy}>Submit job</Button></Box>
			</Stack>

			{job && (
				<Box sx={{ mt: 4 }}>
					<Typography variant="h6">Job {job.job_id}</Typography>
					<Stack direction="row" spacing={1} sx={{ my: 1 }}>
						<Chip label={job.state} color={job.state === "SUCCEEDED" ? "success" : job.state === "FAILED" ? "error" : "default"} />
						<Chip label={job.confidential ? "confidential compute" : "not confidential compute"} color={job.confidential ? "primary" : "warning"} variant="outlined" />
						{job.engine && <Chip label={job.engine} variant="outlined" />}
					</Stack>
					{(job.state === "FAILED" || job.error_code) && <Alert severity={job.error_code === "PARTIAL_FAILURE" ? "warning" : "error"}>{describeOutcome(job.error_code)}</Alert>}

					{(job.state === "AWAITING_APPROVAL" || done) && (
						<Box sx={{ my: 2 }}>
							<Typography variant="subtitle2">Your key file</Typography>
							<Typography variant="body2" sx={{ mb: 1 }}>
								The result is encrypted to your <code>K_user</code>. Choose the key file you gave <code>anamika-bundle pack</code>. It is read in this tab only and is never sent.
							</Typography>
							<input ref={keyInput} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void loadKey(f); }} />
							<Button variant="outlined" size="small" onClick={() => keyInput.current?.click()}>{keys ? "Load a different key file" : "Load key file"}</Button>
							{keyNote && <Typography variant="body2" sx={{ mt: 1 }} color={keys ? "text.secondary" : "error"}>{keyNote}</Typography>}
						</Box>
					)}

					{job.state === "AWAITING_APPROVAL" && keys && <ExploreKGrid ao={ao} jobId={job.job_id} summaryKey={keys.summary} onApproved={async () => setJob(await ao.getJob(job.job_id))} />}

					{done && outputUri && (
						<Alert severity="info" sx={{ mt: 1 }}>
							The result was written to <code>{outputUri}</code> in your container, encrypted to your key. Open it with <code>anamika-bundle unpack --results</code>.
						</Alert>
					)}
					{done && !outputUri && (
						<Button variant="contained" disabled={!keys} onClick={download}>Download and decrypt</Button>
					)}
					{dl && <Typography variant="body2" sx={{ mt: 1 }}>{dl}</Typography>}
					{failures.length > 0 && (
						<Alert severity="warning" sx={{ mt: 1 }}>
							{failures.length} file(s) could not be processed:
							<ul style={{ margin: 0 }}>{failures.map((x) => <li key={x.path}>{x.path}: {describeOutcome(x.error_code)}</li>)}</ul>
						</Alert>
					)}
				</Box>
			)}
		</Box>
	);
};

export default FlowBPage;

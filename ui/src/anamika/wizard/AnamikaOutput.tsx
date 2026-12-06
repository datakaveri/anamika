import { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Alert, Box, Button, Chip, LinearProgress, Stack, Typography } from "@mui/material";
import { AppDispatch, RootState } from "@/store/store";
import { incrementByAmount } from "@/store/counter/counterSlice";
import { makeAoClient } from "../ao/makeAoClient";
import type { Job } from "../ao/aoClient";
import { describeJobOutcome, describeOutcome } from "../bundle/bundleSummary";
import { loadJobSecrets, type SubmittedJob } from "../jobFlow";
import { downloadInWorker } from "../transfer/downloadClient";
import ExploreKGrid from "../registry/ExploreKGrid";
import { isConfidentialApp, NOT_CONFIDENTIAL_NOTICE } from "../anamikaConfig";
import { AoOutputContext, type AoOutputSource } from "./aoOutputContext";
import { makeAoOutputSource } from "./aoOutputSource";
import { clearActiveRun, type ActiveRun } from "./activeRun";
import { outputLayout } from "./wizardJob";
import DirectOutput from "@/components/pages/OutputPage/DirectOutput";
import DicomOutput from "@/components/pages/OutputPage/DicomOutput";
import ImageOutput from "@/components/pages/OutputPage/ImageOutput";

const ACTIVE: Job["state"][] = ["CREATED", "KEY_STORED", "PLANNING", "RUNNING"];

/**
 * The wizard's Output step for a job on the AO path: follows the job, hands the
 * k grid to the user when asked, and on success feeds the decrypted result to
 * the existing output views. Which view is the same decision the standard path
 * makes (a folder is an archive, a single DICOM or image has its viewer,
 * everything else the table/nested/FHIR preview) so users see the same pages.
 */
const AnamikaOutput = ({ run }: { run: ActiveRun }) => {
	const dispatch = useDispatch<AppDispatch>();
	// Verify & Run is two steps back (incrementByAmount sets the step): 7 in the standard flow, 8 in DP.
	const step = useSelector((st: RootState) => st.counter.value);
	const ao = useMemo(makeAoClient, []);
	const [job, setJob] = useState<Job | null>(null);
	const [secrets, setSecrets] = useState<SubmittedJob | null | undefined>(undefined);
	const [err, setErr] = useState<string | null>(null);
	const [result, setResult] = useState<{ stats: AoOutputSource["stats"]; failures: { path: string; error_code: string }[] } | null>(null);

	useEffect(() => { loadJobSecrets(run.jobId).then((s) => setSecrets(s ?? null)).catch(() => setSecrets(null)); }, [run.jobId]);

	const refresh = async () => { try { setJob(await ao.getJob(run.jobId)); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } };
	useEffect(() => { void refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [run.jobId]);
	useEffect(() => {
		if (!job || !ACTIVE.includes(job.state)) return;
		const t = setInterval(refresh, 3000);
		return () => clearInterval(t);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [job]);

	const source: AoOutputSource | null = useMemo(() => {
		if (!secrets) return null;
		return makeAoOutputSource({
			ao, secrets, layout: outputLayout(run.app, run.folder),
			download: downloadInWorker,
			onResult: (r) => setResult({ stats: { k: r.stats.k, rows_out: r.stats.rows_out, rows_suppressed: r.stats.suppressed, bytes: r.blob?.size }, failures: r.failures }),
		});
		// The fields, not the object: the Output page re-reads the run from sessionStorage on every render
		// (a new object each time), and a new `source` would hand the views a new context value, re-running
		// their load effect on every render (React error #185).
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [secrets, ao, run.jobId, run.app, run.folder]);
	// The stats arrive when the load finishes. A new context value carries them while `load`,
	// and the transfer it caches, stays the same.
	const provided = useMemo(() => (source ? { ...source, stats: result?.stats } : null), [source, result]);

	const done = job && (job.state === "SUCCEEDED" || job.error_code === "PARTIAL_FAILURE");
	const View = !run.folder && run.app === "skald_image" ? ImageOutput : !run.folder && run.app === "skald_dicom" ? DicomOutput : DirectOutput;

	return (
		<Box sx={{ p: 3 }}>
			<Typography variant="h5" gutterBottom>Confidential compute run</Typography>
			{!isConfidentialApp(run.app) && <Alert severity="warning" sx={{ mb: 2 }}>{NOT_CONFIDENTIAL_NOTICE}</Alert>}
			{err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}
			<Stack direction="row" spacing={1} sx={{ mb: 2 }} alignItems="center">
				<Typography variant="body2" sx={{ fontFamily: "monospace" }}>{run.jobId}</Typography>
				{job && <Chip size="small" label={job.state} color={job.state === "SUCCEEDED" ? "success" : job.state === "FAILED" ? "error" : "default"} />}
				{job?.phase && <Chip size="small" variant="outlined" label={job.phase} />}
				{job?.engine && <Chip size="small" variant="outlined" label={job.engine} />}
			</Stack>
			{job && ACTIVE.includes(job.state) && <Box sx={{ mb: 2 }}><LinearProgress /><Typography variant="body2" sx={{ mt: 1 }}>The job is running in a confidential virtual machine. This page updates on its own; you can close it and come back from Confidential compute.</Typography></Box>}
			{job && (job.state === "FAILED" || job.error_code) && <Alert severity={job.error_code === "PARTIAL_FAILURE" ? "warning" : "error"} sx={{ mb: 2 }}>{describeJobOutcome(job.error_code, secrets?.manifest)}</Alert>}
			{job?.state === "AWAITING_APPROVAL" && (secrets
				? <ExploreKGrid ao={ao} jobId={run.jobId} summaryKey={secrets.keys.summary} onApproved={refresh} />
				: <Alert severity="warning">The keys for this job are not in this browser, so its grid cannot be opened here.</Alert>)}
			{result && result.failures.length > 0 && (
				<Alert severity="warning" sx={{ mb: 2 }}>
					{result.failures.length} file(s) could not be processed:
					<ul style={{ margin: 0 }}>{result.failures.map((x) => <li key={x.path}>{x.path}: {describeOutcome(x.error_code)}</li>)}</ul>
				</Alert>
			)}
			{done && secrets === null && <Alert severity="warning">The keys for this job are not in this browser, so its output cannot be decrypted here.</Alert>}
			{done && provided && <AoOutputContext.Provider value={provided}><View /></AoOutputContext.Provider>}
			<Stack direction="row" spacing={1} sx={{ mt: 2 }}>
				<Button onClick={() => { clearActiveRun(); dispatch(incrementByAmount(step - 2)); }}>Previous</Button>
			</Stack>
		</Box>
	);
};

export default AnamikaOutput;

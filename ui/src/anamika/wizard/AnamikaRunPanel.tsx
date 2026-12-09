import { useEffect, useState } from "react";
import { Alert, Box, Button, Checkbox, FormControlLabel, LinearProgress, Stack, Typography } from "@mui/material";
import type { AoClient, SavedKey } from "../ao/aoClient";
import { isConfidentialApp, NOT_CONFIDENTIAL_NOTICE } from "../anamikaConfig";
import ColumnKeyPicker from "../registry/ColumnKeyPicker";
import { toChoices, type PickerState } from "../registry/keyChoices";
import { submitJob, type SubmittedJob, type UploadFn } from "../jobFlow";
import type { PrepInput, PrepPlan } from "../prep/bundlePrep";
import type { ApplicationId } from "../bundle/manifest";
import type { JobRequest } from "../ao/aoClient";
import { TECHNIQUE_LABEL, type ProtectedColumn } from "./wizardJob";
import type { ProgressStore, UploadRecord } from "../transfer/uploadProgress";

type Stage = "idle" | "preparing" | "creating" | "attesting" | "uploading" | "confirming";
const STAGE_TEXT: Record<Stage, string> = {
	idle: "", preparing: "Splitting and fingerprinting your data in this browser…",
	creating: "Creating the job…", attesting: "Checking the orchestrator's attestation, then sending it the key…",
	uploading: "Encrypting and uploading to storage…", confirming: "Confirming the upload…",
};

export type AoLike = Pick<AoClient, "createJob" | "sendJobKey" | "uploaded" | "saveKey" | "uploadUrl" | "listKeys"> & Partial<Pick<AoClient, "listVaults">>;

interface Props {
	ao: AoLike;
	app: ApplicationId;
	/** The wizard's own config, exactly as the middleware path would send it. Null when it cannot be built. */
	config: Record<string, unknown> | null;
	configError?: string | null;
	dataType?: JobRequest["data_type"];
	/** What will be sent, in words ("hospital.xlsx, 3 sheets"). */
	dataSummary: string;
	columns: ProtectedColumn[];
	needsNer?: boolean;
	label: string;
	folder: boolean;
	prep?: UploadRecord["prep"];
	prepare: (onProgress: (parts: number) => void) => Promise<{ input: PrepInput; plan: PrepPlan }>;
	upload: (onProgress: (pct: number) => void) => UploadFn;
	onCancelUpload?: () => void;
	/** `marks`: when the job reached CREATED, KEY_STORED and PLANNING (upload confirmed), as seen from here. */
	onDone: (s: SubmittedJob, marks?: Record<string, string>) => void | Promise<void>;
	onPrevious: () => void;
	progressStore?: ProgressStore;
}

/**
 * The wizard's Verify & Run step on the confidential-compute path. It adds no
 * new configuration: everything below the summary was chosen in the earlier
 * steps. What it adds is the one decision only this path has (which key
 * protects each hashed, encrypted or tokenised column) and the run itself.
 */
const AnamikaRunPanel = (p: Props) => {
	const [saved, setSaved] = useState<SavedKey[]>([]);
	const [picks, setPicks] = useState<Record<string, PickerState>>({});
	const [exploreK, setExploreK] = useState(false);
	const [stage, setStage] = useState<Stage>("idle");
	const [progress, setProgress] = useState<number | null>(null);
	const [err, setErr] = useState<string | null>(null);

	useEffect(() => { p.ao.listKeys().then(setSaved).catch(() => setSaved([])); }, [p.ao]);

	const busy = stage !== "idle";
	const { choices, error: pickError } = toChoices(p.columns, picks, saved);
	const blocked = p.config === null ? p.configError ?? "The configuration is not ready." : pickError ?? null;

	const run = async () => {
		if (blocked || !p.config) return setErr(blocked);
		setErr(null); setStage("preparing"); setProgress(null);
		const marks: Record<string, string> = {};
		const now = () => new Date().toISOString();
		try {
			const { input, plan } = await p.prepare(() => undefined);
			const sub = await submitJob({
				ao: p.ao, input, plan, application: p.app, config: p.config, columnKeys: choices,
				dataType: p.dataType, needsNer: p.needsNer, exploreK: exploreK && p.app === "kanon",
				label: p.label, folder: p.folder, prep: p.prep, progressStore: p.progressStore,
				onStage: (s) => {
					// jobFlow's order: creating → attesting (the job exists) → uploading (its key is stored) → confirming.
					if (s === "attesting") marks.CREATED = now();
					if (s === "uploading") marks.KEY_STORED = now();
					setStage(s); setProgress(null);
				},
				upload: p.upload((pct) => setProgress(pct)),
			});
			await p.onDone(sub, { ...marks, PLANNING: now() });
		} catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
		setStage("idle"); setProgress(null);
	};

	return (
		<Box sx={{ p: 3, maxWidth: 900, mx: "auto" }}>
			<Typography variant="h5" gutterBottom>Run with confidential compute</Typography>
			<Typography variant="body2" sx={{ mb: 2 }}>
				Your data is encrypted in this browser before it leaves. The orchestrator only brokers keys and scheduling; it never sees your data or this configuration.
			</Typography>
			{!isConfidentialApp(p.app) && <Alert severity="warning" sx={{ mb: 2 }}>{NOT_CONFIDENTIAL_NOTICE}</Alert>}
			{err && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr(null)}>{err}</Alert>}
			{p.config === null && <Alert severity="warning" sx={{ mb: 2 }}>{p.configError}</Alert>}

			<Typography variant="body2" sx={{ mb: 2 }}><strong>Data:</strong> {p.dataSummary}</Typography>

			{p.columns.length > 0 && (
				<Box sx={{ mb: 2 }}>
					<Typography variant="subtitle1">Keys for protected columns</Typography>
					<Typography variant="body2" sx={{ mb: 1 }}>
						A new key is made for this job only, by default. Choose a saved key to get the same output for the same input across jobs, or save this one under a name.
					</Typography>
					<Stack spacing={0.5} sx={{ mb: 1 }}>
						{Array.from(new Set(p.columns.map((c) => c.technique))).map((t) => (
							<Typography key={t} variant="caption" color="text.secondary">{TECHNIQUE_LABEL[t]}: {p.columns.filter((c) => c.technique === t).map((c) => c.column).join(", ")}</Typography>
						))}
					</Stack>
					<ColumnKeyPicker columns={p.columns} savedKeys={saved} value={picks} onChange={setPicks} />
				</Box>
			)}

			{p.app === "kanon" && (
				<FormControlLabel label="Explore k first (run the parameter grid, then choose)" control={<Checkbox checked={exploreK} disabled={busy} onChange={(e) => setExploreK(e.target.checked)} />} />
			)}

			<Stack direction="row" spacing={1} sx={{ mt: 2 }}>
				<Button onClick={p.onPrevious} disabled={busy}>Previous</Button>
				<Button variant="contained" onClick={run} disabled={busy || !!blocked}>Encrypt and run</Button>
				{stage === "uploading" && p.onCancelUpload && <Button onClick={p.onCancelUpload}>Cancel upload</Button>}
			</Stack>
			{pickError && <Typography variant="caption" color="error" display="block" sx={{ mt: 1 }}>{pickError}</Typography>}
			{busy && <Box sx={{ mt: 2 }}><Typography variant="body2">{STAGE_TEXT[stage]}</Typography><LinearProgress variant={progress === null ? "indeterminate" : "determinate"} value={progress ?? 0} /></Box>}
		</Box>
	);
};

export default AnamikaRunPanel;

import { useContext, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
	Alert,
	AlertTitle,
	Box,
	Button,
	Chip,
	CircularProgress,
	LinearProgress,
	ToggleButton,
	ToggleButtonGroup,
	Typography,
} from "@mui/material";
import DownloadIcon from "@mui/icons-material/Download";
import LockOpenIcon from "@mui/icons-material/LockOpen";
import VisibilityIcon from "@mui/icons-material/Visibility";
import { fetchOutput, getOutput } from "@/store/output/outputSlice";
import type { AppDispatch, RootState } from "@/store/store";
import { selectAccessToken } from "@/store/auth/authSlice";
import { getDirectUpload } from "@/store/directUpload/directUploadSlice";
import { tee_url } from "@/environments/environments";
import { formatFileSize } from "@/utils/fileUtils";
import { getUsableToken } from "@/utils/authStorage";
import {
	downloadEncryptedOutput,
	saveBlob,
} from "@/components/ReusableComponents/DatasetUploadWorker/datasetUploadClient";
import { idbGet, idbSafe, STORE_OUTPUT_KEYS } from "@/utils/idb";
import { FormValuesContext } from "@/components/pages";
import {
	getLocalDatasetFormat,
	getLocalDatasetPreviewRows,
	getLocalDatasetSheets,
} from "@/store/localDataset/localDatasetSlice";
import { FORMAT_LABEL, outputFormatOf, readOutputWorkbook, type OutputFormat } from "@/utils/outputPreview";
import { BeforeAfterCard, buildColTechniqueMap } from "./KAnonOutput";
import NestedOutputPreview from "./NestedOutputPreview";
import FhirOutputPreview from "./FhirOutputPreview";
import { fhirSection } from "@/utils/fhirConfig";
import { localFileRef } from "@/store/localDataset/localFileRef";
import { getFormValues } from "@/store/pipeline/pipelineSlice";
import { nestedSection } from "@/utils/nestedJson";
import { previewCsvHead, previewJsonHead } from "@/utils/headPreview";
import { AO_OUTPUT_URL, useAoOutput } from "@/anamika/wizard/aoOutputContext";
import { DIRECT_RUN_ID_KEY } from "@/components/pages/LocalFileSelector/LocalFileSelector";

/**
 * Output view for a direct-upload run.
 *
 * The enclave writes the anonymised result to blob storage encrypted under the
 * `outputKey` this browser generated at session start and wrapped to the
 * enclave's attested public key. So the storage account holds ciphertext it
 * cannot read, the middleware proxies bytes it cannot read, and only this
 * browser — holding the matching key in IndexedDB — can decrypt it.
 *
 * The decryption itself happens in a worker, streaming, so a 100 MB output never
 * lands in the main-thread heap.
 */

interface DirectOutputPayload {
	outputBlobUrl?: string;
	filename?: string;
	bytes?: number;
	expires_at?: string;
	rows_out?: number;
	rows_suppressed?: number;
	k?: number;
}

interface StoredOutputKey {
	runId: string;
	key: CryptoKey;
	fileName?: string;
}

const PREVIEW_BYTES = 256 * 1024;
const PREVIEW_ROWS = 10;
/**
 * A workbook has no head slice (an .xlsx is a zip), so it is read whole. Above
 * this it is not previewed at all rather than stalling the tab; the download is
 * unaffected.
 */
const XLSX_PREVIEW_MAX_BYTES = 30 * 1024 * 1024;


const getDirectPayload = (output: unknown): DirectOutputPayload | undefined =>
	(output as { outputs?: { direct?: DirectOutputPayload } })?.outputs?.direct;

function formatExpiry(iso?: string): string | null {
	if (!iso) return null;
	const ms = new Date(iso).getTime() - Date.now();
	if (Number.isNaN(ms)) return null;
	if (ms <= 0) return "expired";
	const minutes = Math.round(ms / 60000);
	if (minutes < 60) return `${minutes} min`;
	return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const DirectOutput = () => {
	const dispatch = useDispatch<AppDispatch>();
	const output = useSelector(getOutput);
	const accessToken = useSelector(selectAccessToken);
	const directUpload = useSelector(getDirectUpload);

	// Inside a confidential-compute run the loader and the run's stats come from the
	// AO job; every preview below is unchanged and reads the same decrypted Blob.
	const aoOutput = useAoOutput();
	const payload = aoOutput ? aoOutput.stats : getDirectPayload(output);
	// The job's own output_url wins over the one in the global status blob.
	//
	// /enclave/status answers about whichever enclave the proxy happens to reach,
	// which was unambiguous when there was one enclave and one job. With five
	// enclaves and a queue it can describe somebody else's run, so the URL that
	// GET /jobs/<id> returned for THIS job is the only trustworthy source.
	// The status payload stays as a fallback for runs predating the job queue.
	const jobOutputUrl = useSelector((state: RootState) => state.jobs.outputUrl);
	const outputUrl = aoOutput ? AO_OUTPUT_URL : jobOutputUrl || (payload as DirectOutputPayload | undefined)?.outputBlobUrl;

	const [downloading, setDownloading] = useState(false);
	const [received, setReceived] = useState(0);
	const [total, setTotal] = useState<number | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);
	const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
	// A workbook output, sheet by sheet; null for every other format.
	const [outputSheets, setOutputSheets] = useState<{ name: string; rows: Record<string, unknown>[] }[] | null>(null);
	const [activeSheet, setActiveSheet] = useState(0);
	const [outputFormat, setOutputFormat] = useState<OutputFormat | null>(null);
	const [jsonView, setJsonView] = useState<"table" | "json">("table");
	// A FHIR Bundle run's output: previewed as a bundle, never as table rows
	// (its `entry` list as rows put whole resources in cells: React error #31).
	const [fhirOutput, setFhirOutput] = useState<Blob | null>(null);
	const [previewNote, setPreviewNote] = useState<string | null>(null);
	const [previewing, setPreviewing] = useState(false);
	const [decrypted, setDecrypted] = useState<{ blob: Blob; name: string } | null>(null);
	const autoPreviewTriedRef = useRef(false);

	// Before/after reuses the same card as the normal flow: the uploaded file's
	// head-slice preview on one side, the decrypted output on the other.
	const values = useContext(FormValuesContext);
	const beforeRows = useSelector(getLocalDatasetPreviewRows);
	const inputFormat = useSelector(getLocalDatasetFormat);
	const inputSheets = useSelector(getLocalDatasetSheets);
	const colTechniqueMap = buildColTechniqueMap(values, values?.data_type || "");

	// The config that was submitted: the store's copy, or the one saved at
	// Continue when a reload has emptied the store. A nested_json config gets the
	// field-by-field view; the tabular card would show nested objects as
	// "[object Object]".
	const submittedConfig = useSelector(getFormValues);
	const nested = (() => {
		const fromStore = nestedSection(submittedConfig);
		if (fromStore) return fromStore;
		try {
			return nestedSection(JSON.parse(localStorage.getItem("formValues") || "null"));
		} catch {
			return null;
		}
	})();
	const fhirRun = (() => {
		const fromStore = fhirSection(submittedConfig);
		if (fromStore) return fromStore;
		try {
			return fhirSection(JSON.parse(localStorage.getItem("formValues") || "null"));
		} catch {
			return null;
		}
	})();
	const hasPreview = previewRows.length > 0 || fhirOutput !== null;
	const expiresAt = (payload as DirectOutputPayload | undefined)?.expires_at;
	const [expiresIn, setExpiresIn] = useState<string | null>(formatExpiry(expiresAt));

	// The job id IS the run id: it is what the output container's AAD is bound to
	// and what the output key is filed under. Redux state does not survive a
	// reload, so fall back to the copy parked in sessionStorage at submit.
	const runId =
		directUpload.jobId || sessionStorage.getItem(DIRECT_RUN_ID_KEY) || null;

	useEffect(() => {
		if (!expiresAt) return;
		const id = window.setInterval(() => setExpiresIn(formatExpiry(expiresAt)), 30_000);
		return () => window.clearInterval(id);
	}, [expiresAt]);

	/**
	 * Fetch + decrypt once, then reuse. Preview and Save both need the plaintext,
	 * and decrypting twice would double the transfer for no reason. The Blob is
	 * browser-managed (usually disk-backed), so holding it costs far less heap
	 * than the row objects a full parse would produce.
	 */
	const ensureDecrypted = async (): Promise<{ blob: Blob; name: string } | null> => {
		if (decrypted) return decrypted;

		if (aoOutput) {
			setReceived(0);
			setTotal(null);
			const r = await aoOutput.load((done, parts) => { setReceived(done); setTotal(parts); });
			const next = { blob: r.blob, name: r.filename };
			setDecrypted(next);
			return next;
		}

		if (!outputUrl) {
			setError("The enclave did not report an output location.");
			return null;
		}
		// Read at call time, not from the value captured when the page mounted: the
		// pipeline runs for minutes between upload and download, and these tokens
		// last 300 s, so the mounted one is very likely stale by now.
		const token = getUsableToken(accessToken);
		if (!token) {
			setError("Your session has expired. Sign in again — the run is still here.");
			return null;
		}
		if (!runId) {
			setError(
				"This run's decryption key could not be identified. The output can only be decrypted in the browser session that started the run."
			);
			return null;
		}

		const stored = await idbSafe(
			() => idbGet<StoredOutputKey>(STORE_OUTPUT_KEYS, runId),
			undefined
		);
		if (!stored?.key) {
			setError(
				"The decryption key for this run is not in this browser. Outputs are encrypted to a key that never leaves the browser that started the run, so it cannot be recovered elsewhere."
			);
			return null;
		}

		setReceived(0);
		setTotal(null);
		const result = await downloadEncryptedOutput(
			{
				downloadUrl: `${tee_url.url}/enclave/output/download?url=${encodeURIComponent(outputUrl)}`,
				accessToken: token,
				outputKey: stored.key,
			},
			(receivedBytes, totalBytes) => {
				setReceived(receivedBytes);
				setTotal(totalBytes);
			}
		);
		const next = {
			blob: result.blob,
			name: result.filename || stored.fileName || "anonymised-output",
		};
		setDecrypted(next);
		return next;
	};

	/** Parse a head slice only — the output can be 100 MB. */
	const buildPreview = async (blob: Blob, name: string) => {
		// A folder run's result is an archive — one output per input file. Read
		// as CSV it would "preview" tar headers as rows.
		if (/\.(tar|zip)$/i.test(name)) {
			setPreviewRows([]);
			setPreviewNote("This run produced an archive with one result per file. Download it to open them.");
			return;
		}
		const format = blob.type === "application/json" ? "json" : outputFormatOf(name);
		setOutputFormat(format);
		if (fhirRun && format === "json") {
			setPreviewRows([]);
			setPreviewNote(null);
			setFhirOutput(blob);
			return;
		}
		try {
			if (format === "excel") {
				// Read with the same SheetJS reader the Data step used for the input,
				// so a sheet here lines up with the same sheet there. Parsed as CSV it
				// was zip bytes and never previewed at all.
				if (blob.size > XLSX_PREVIEW_MAX_BYTES) {
					setPreviewRows([]);
					setOutputSheets(null);
					setPreviewNote("This workbook is too large to preview here, but it downloads correctly.");
					return;
				}
				const sheets = await readOutputWorkbook(blob, PREVIEW_ROWS);
				setOutputSheets(sheets);
				setActiveSheet(0);
				setPreviewRows(sheets[0]?.rows ?? []);
				setPreviewNote(sheets.length ? null : "The workbook has no sheets to preview.");
				return;
			}
			setOutputSheets(null);
			const head =
				format === "json"
					? await previewJsonHead(blob, PREVIEW_BYTES, PREVIEW_ROWS)
					: await previewCsvHead(blob, PREVIEW_BYTES, PREVIEW_ROWS);
			setPreviewRows(head.rows);
			setPreviewNote(null);
		} catch {
			setPreviewRows([]);
			setPreviewNote("The output could not be previewed here, but it downloads correctly.");
		}
	};

	const handlePreview = async () => {
		setError(null);
		setPreviewing(true);
		try {
			const result = await ensureDecrypted();
			if (result) await buildPreview(result.blob, result.name);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Could not load the output");
		} finally {
			setPreviewing(false);
		}
	};

	const handleDownload = async () => {
		setError(null);
		setSaved(false);
		setDownloading(true);
		try {
			const result = await ensureDecrypted();
			if (!result) return;
			saveBlob(result.blob, result.name);
			setSaved(true);
			if (!hasPreview) await buildPreview(result.blob, result.name);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Download failed");
		} finally {
			setDownloading(false);
		}
	};

	// Preview as soon as the output exists, with no click. Anyone on this page is
	// here to get the result and will download it anyway, so fetching it up front
	// is a prefetch rather than wasted transfer — and it means the anonymised data
	// is simply visible, which is what the page is for.
	useEffect(() => {
		if (!outputUrl || autoPreviewTriedRef.current) return;
		autoPreviewTriedRef.current = true;
		void handlePreview();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [outputUrl]);

	if (!outputUrl) {
		// The pipeline reports success before the encrypted container has been
		// uploaded, so this state is usually "not yet" rather than "never". Say so,
		// and offer a manual re-check instead of presenting it as a failure.
		return (
			<Box sx={{ p: 3 }}>
				<Alert
					severity="info"
					action={
						<Button size="small" color="inherit" onClick={() => dispatch(fetchOutput())}>
							Check again
						</Button>
					}
				>
					<AlertTitle>Finalising the anonymised output</AlertTitle>
					The run finished and the secure environment is encrypting the result before making it
					available. This page refreshes on its own — if it stays here for more than a
					minute or two, the secure environment did not publish an output location
					(<code>outputs.direct.outputBlobUrl</code>).
				</Alert>
			</Box>
		);
	}

	const percent = total && total > 0 ? Math.min(100, (received / total) * 100) : 0;

	return (
		<Box sx={{ p: 3 }}>
			<Box
				sx={{
					display: "flex",
					alignItems: "center",
					justifyContent: "space-between",
					gap: 2,
					flexWrap: "wrap",
					mb: 2,
				}}
			>
				<Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
					<Typography variant="h5">Anonymised output</Typography>
					<Chip size="small" color="success" icon={<LockOpenIcon />} label="Encrypted to this browser" />
					{expiresIn && (
						<Chip
							size="small"
							color={expiresIn === "expired" ? "error" : "warning"}
							variant="outlined"
							label={expiresIn === "expired" ? "Expired" : `Expires in ${expiresIn}`}
						/>
					)}
				</Box>
				<Box sx={{ display: "flex", gap: 1 }}>
					{!hasPreview && !previewing && (
						<Button
							variant="outlined"
							onClick={handlePreview}
							disabled={downloading}
							startIcon={<VisibilityIcon />}
						>
							Retry preview
						</Button>
					)}
					<Button
						variant="contained"
						onClick={handleDownload}
						disabled={downloading || previewing}
						startIcon={
							downloading ? <CircularProgress size={16} color="inherit" /> : <DownloadIcon />
						}
					>
						{downloading ? "Saving…" : "Download anonymised dataset"}
					</Button>
				</Box>
			</Box>

			{aoOutput ? (
				<Alert severity="info" sx={{ mb: 2 }}>
					<AlertTitle>Keep this browser's data</AlertTitle>
					The result is encrypted with keys that exist only in this browser. Clearing site data
					makes it unreadable, so download it now.
				</Alert>
			) : (
				<Alert severity="warning" sx={{ mb: 2 }}>
					<AlertTitle>Download before you close this tab</AlertTitle>
					This result is not stored anywhere you can get back to. It is encrypted with a key held
					only by this browser and is deleted from the secure environment when it expires — after that, the
					run has to be repeated.
				</Alert>
			)}

			{downloading && (
				<Box sx={{ mb: 2 }}>
					<LinearProgress
						variant={total ? "determinate" : "indeterminate"}
						value={percent}
						sx={{ height: 8, borderRadius: 4 }}
					/>
					<Typography variant="caption" color="text.secondary">
						{aoOutput
							? `Downloading and decrypting — part ${received}${total ? ` of ${total}` : ""}`
							: `Downloading and decrypting — ${formatFileSize(received)}${total ? ` of ${formatFileSize(total)}` : ""}`}
					</Typography>
				</Box>
			)}

			{error && (
				<Alert severity="error" sx={{ mb: 2 }}>
					{error}
				</Alert>
			)}

			{previewing && !hasPreview && (
				<Box sx={{ mb: 2 }}>
					<LinearProgress sx={{ height: 6, borderRadius: 3 }} />
					<Typography variant="caption" color="text.secondary">
						Decrypting the output to build a preview…
					</Typography>
				</Box>
			)}

			{/*
			 * The output is meant to come back in the format that was uploaded. When
			 * it does not (a JSON or Excel run with free-text anonymisation currently
			 * returns CSV), say so rather than letting the table hide it.
			 */}
			{outputFormat &&
				inputFormat &&
				FORMAT_LABEL[inputFormat] &&
				FORMAT_LABEL[outputFormat] &&
				inputFormat !== outputFormat && (
					<Alert severity="warning" sx={{ mb: 2 }}>
						You uploaded {FORMAT_LABEL[inputFormat]}, but the secure environment returned{" "}
						{FORMAT_LABEL[outputFormat]}. The data is anonymised; only the file format differs from
						your input.
					</Alert>
				)}

			{outputSheets && outputSheets.length > 1 && (
				<Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", mb: 1 }}>
					{outputSheets.map((sh, i) => (
						<Chip
							key={sh.name}
							label={sh.name}
							size="small"
							color={i === activeSheet ? "primary" : "default"}
							variant={i === activeSheet ? "filled" : "outlined"}
							onClick={() => {
								setActiveSheet(i);
								setPreviewRows(sh.rows);
							}}
						/>
					))}
				</Box>
			)}

			{previewRows.length > 0 && outputFormat === "json" && !nested && (
				<ToggleButtonGroup
					size="small"
					exclusive
					value={jsonView}
					onChange={(_, v) => v && setJsonView(v)}
					sx={{ mb: 1 }}
				>
					<ToggleButton value="table">Table</ToggleButton>
					<ToggleButton value="json">JSON</ToggleButton>
				</ToggleButtonGroup>
			)}

			{previewRows.length > 0 && outputFormat === "json" && !nested && jsonView === "json" && (
				<Box
					component="pre"
					sx={{
						m: 0,
						mb: 3,
						p: 1.5,
						maxHeight: 480,
						overflow: "auto",
						bgcolor: "action.hover",
						borderRadius: 1,
						fontFamily: "monospace",
						fontSize: "0.78rem",
					}}
				>
					{JSON.stringify(previewRows, null, 2)}
				</Box>
			)}

			{previewRows.length > 0 && !(outputFormat === "json" && !nested && jsonView === "json") && (
				<Box sx={{ mb: 3 }}>
					{nested ? (
						<NestedOutputPreview
							beforeRows={beforeRows as Record<string, unknown>[]}
							afterRows={previewRows}
							section={nested}
						/>
					) : (
						<BeforeAfterCard
							beforeRows={
								(outputSheets &&
									inputSheets?.find((sh) => sh.name === outputSheets[activeSheet]?.name)?.rows) ||
								beforeRows
							}
							afterRows={previewRows}
							colTechniqueMap={colTechniqueMap}
						/>
					)}
				</Box>
			)}

			{fhirOutput && <FhirOutputPreview output={fhirOutput} input={localFileRef.file} />}

			{previewNote && (
				<Alert severity="info" sx={{ mb: 2 }}>
					{previewNote}
				</Alert>
			)}

			{saved && (
				<Alert severity="success" sx={{ mb: 2 }}>
					Decrypted and saved. Integrity verified against the secure environment's checksum.
				</Alert>
			)}

			{(payload?.rows_out !== undefined ||
				payload?.rows_suppressed !== undefined ||
				payload?.k !== undefined ||
				payload?.bytes !== undefined) && (
				<Box
					sx={{
						p: 2,
						border: "1px solid",
						borderColor: "divider",
						borderRadius: "12px",
						display: "flex",
						flexWrap: "wrap",
						gap: 3,
					}}
				>
					{payload?.k !== undefined && (
						<Box>
							<Typography variant="caption" color="text.secondary" display="block">
								k
							</Typography>
							<Typography variant="body2" fontWeight={600}>
								{payload.k}
							</Typography>
						</Box>
					)}
					{payload?.rows_out !== undefined && (
						<Box>
							<Typography variant="caption" color="text.secondary" display="block">
								Rows released
							</Typography>
							<Typography variant="body2" fontWeight={600}>
								{payload.rows_out.toLocaleString()}
							</Typography>
						</Box>
					)}
					{payload?.rows_suppressed !== undefined && (
						<Box>
							<Typography variant="caption" color="text.secondary" display="block">
								Rows suppressed
							</Typography>
							<Typography variant="body2" fontWeight={600}>
								{payload.rows_suppressed.toLocaleString()}
							</Typography>
						</Box>
					)}
					{payload?.bytes !== undefined && (
						<Box>
							<Typography variant="caption" color="text.secondary" display="block">
								Size
							</Typography>
							<Typography variant="body2" fontWeight={600}>
								{formatFileSize(payload.bytes)}
							</Typography>
						</Box>
					)}
				</Box>
			)}
		</Box>
	);
};

export default DirectOutput;

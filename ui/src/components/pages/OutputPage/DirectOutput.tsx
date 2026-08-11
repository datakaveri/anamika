import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
	Alert,
	AlertTitle,
	Box,
	Button,
	Chip,
	CircularProgress,
	LinearProgress,
	Typography,
} from "@mui/material";
import DownloadIcon from "@mui/icons-material/Download";
import LockOpenIcon from "@mui/icons-material/LockOpen";
import { fetchOutput, getOutput } from "@/store/output/outputSlice";
import type { AppDispatch } from "@/store/store";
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
import DatasetPreview from "@/components/ReusableComponents/DatasetPreview/DatasetPreview";
import { previewCsvHead, previewJsonHead } from "@/utils/headPreview";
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

	const payload = getDirectPayload(output);
	const outputUrl = payload?.outputBlobUrl;

	const [downloading, setDownloading] = useState(false);
	const [received, setReceived] = useState(0);
	const [total, setTotal] = useState<number | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);
	const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
	const [previewFormat, setPreviewFormat] = useState<"csv" | "json">("csv");
	const [previewNote, setPreviewNote] = useState<string | null>(null);
	const [expiresIn, setExpiresIn] = useState<string | null>(formatExpiry(payload?.expires_at));

	// Redux state does not survive a reload, so fall back to the run id parked in
	// sessionStorage when the bundle was sent.
	const runId =
		directUpload.runId ||
		directUpload.uploadId ||
		sessionStorage.getItem(DIRECT_RUN_ID_KEY) ||
		null;

	useEffect(() => {
		if (!payload?.expires_at) return;
		const id = window.setInterval(() => setExpiresIn(formatExpiry(payload.expires_at)), 30_000);
		return () => window.clearInterval(id);
	}, [payload?.expires_at]);

	const handleDownload = async () => {
		setError(null);
		setSaved(false);

		if (!outputUrl) {
			setError("The enclave did not report an output location.");
			return;
		}
		// Read at click time, not from the value captured when the page mounted:
		// the pipeline runs for minutes between upload and download, and these
		// tokens last 300 s, so the mounted one is very likely stale by now.
		const token = getUsableToken(accessToken);
		if (!token) {
			setError(
				"Your session has expired. Sign in again (or paste a fresh token) and click Download — the run is still here."
			);
			return;
		}
		if (!runId) {
			setError(
				"This run's decryption key could not be identified. The output can only be decrypted in the browser session that started the run."
			);
			return;
		}

		const stored = await idbSafe(
			() => idbGet<StoredOutputKey>(STORE_OUTPUT_KEYS, runId),
			undefined
		);
		if (!stored?.key) {
			setError(
				"The decryption key for this run is not in this browser. Outputs are encrypted to a key that never leaves the browser that started the run, so it cannot be recovered elsewhere."
			);
			return;
		}

		setDownloading(true);
		setReceived(0);
		setTotal(null);
		try {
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
			const name = result.filename || stored.fileName || "anonymised-output";
			saveBlob(result.blob, name);
			setSaved(true);

			// Preview from a head slice of the decrypted Blob — never the whole thing.
			// The output can be 100 MB; parsing it in full would cost far more memory
			// than the decryption we just budgeted so carefully for.
			try {
				const isJson = /\.json$/i.test(name) || result.blob.type === "application/json";
				const head = isJson
					? await previewJsonHead(result.blob, PREVIEW_BYTES, PREVIEW_ROWS)
					: await previewCsvHead(result.blob, PREVIEW_BYTES, PREVIEW_ROWS);
				setPreviewFormat(isJson ? "json" : "csv");
				setPreviewRows(head.rows);
				setPreviewNote(
					head.rows.length
						? `First ${head.rows.length} row${head.rows.length === 1 ? "" : "s"} of the decrypted output.`
						: null
				);
			} catch {
				// A preview failure must never look like a download failure — the file
				// is already saved and verified at this point.
				setPreviewRows([]);
				setPreviewNote("The file was saved, but could not be previewed here.");
			}
		} catch (e) {
			setError(e instanceof Error ? e.message : "Download failed");
		} finally {
			setDownloading(false);
		}
	};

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
					The run finished and the enclave is encrypting the result before making it
					available. This page refreshes on its own — if it stays here for more than a
					minute or two, the enclave did not publish an output location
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
				<Button
					variant="contained"
					onClick={handleDownload}
					disabled={downloading}
					startIcon={
						downloading ? <CircularProgress size={16} color="inherit" /> : <DownloadIcon />
					}
				>
					{downloading ? "Decrypting…" : "Download anonymised dataset"}
				</Button>
			</Box>

			<Alert severity="warning" sx={{ mb: 2 }}>
				<AlertTitle>Download before you close this tab</AlertTitle>
				This result is not stored anywhere you can get back to. It is encrypted with a key held
				only by this browser and is deleted from the enclave when it expires — after that, the
				run has to be repeated.
			</Alert>

			{downloading && (
				<Box sx={{ mb: 2 }}>
					<LinearProgress
						variant={total ? "determinate" : "indeterminate"}
						value={percent}
						sx={{ height: 8, borderRadius: 4 }}
					/>
					<Typography variant="caption" color="text.secondary">
						Downloading and decrypting — {formatFileSize(received)}
						{total ? ` of ${formatFileSize(total)}` : ""}
					</Typography>
				</Box>
			)}

			{error && (
				<Alert severity="error" sx={{ mb: 2 }}>
					{error}
				</Alert>
			)}

			{saved && previewRows.length > 0 && (
				<Box sx={{ mb: 3 }}>
					<Typography variant="subtitle2" sx={{ mb: 1 }}>
						Anonymised output preview
					</Typography>
					{previewNote && (
						<Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
							{previewNote}
						</Typography>
					)}
					<DatasetPreview format={previewFormat} rows={previewRows} />
				</Box>
			)}

			{saved && previewRows.length === 0 && previewNote && (
				<Alert severity="info" sx={{ mb: 2 }}>
					{previewNote}
				</Alert>
			)}

			{saved && (
				<Alert severity="success" sx={{ mb: 2 }}>
					Decrypted and saved. Integrity verified against the enclave's checksum.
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

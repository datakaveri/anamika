import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import {
	Alert,
	Box,
	Button,
	Chip,
	CircularProgress,
	LinearProgress,
	Typography,
} from "@mui/material";
import DownloadIcon from "@mui/icons-material/Download";
import { getOutput } from "@/store/output/outputSlice";
import type { RootState } from "@/store/store";
import { formatFileSize } from "@/utils/fileUtils";
import ImageCompare from "@/components/ReusableComponents/ImageCompare/ImageCompare";
import { localFileRef } from "@/store/localDataset/localFileRef";
import { AO_OUTPUT_URL, useAoOutput } from "@/anamika/wizard/aoOutputContext";
import { useDecryptedOutput } from "@/components/ReusableComponents/OutputDecrypt/useDecryptedOutput";

/**
 * Output view for skald-image runs.
 *
 * The enclave writes the redacted image back to blob storage encrypted, exactly
 * as the DICOM flow does, so the browser can download it but not display it —
 * the dataset key never leaves the enclave. The input is rendered locally from
 * the file the user already has, which needs no round trip.
 */

interface ImageOutputPayload {
	outputBlobUrl?: string;
	filename?: string;
	bytes?: number;
	error?: string | null;
	/** Per-class detection counts, e.g. { license_plate: 2, person: 1 }. */
	detections?: Record<string, number>;
	redacted_regions?: number;
	conf?: number;
	mask_mode?: string;
}

const getImagePayload = (output: unknown): ImageOutputPayload | undefined =>
	(output as { outputs?: { image?: ImageOutputPayload } })?.outputs?.image;

/**
 * Direct-upload runs write the encrypted result to `outputs.direct` (and report
 * it on the job) rather than `outputs.image`, because the container is the same
 * whatever the pipeline produced. The result is still a redacted image, so this
 * view is still the right one — it just has to look in both places for the URL.
 */
const getDirectOutputUrl = (output: unknown): string | undefined =>
	(output as { outputs?: { direct?: { outputBlobUrl?: string } } })?.outputs?.direct
		?.outputBlobUrl;

const ImageOutput = () => {
	const output = useSelector(getOutput);
	const jobOutputUrl = useSelector((state: RootState) => state.jobs.outputUrl);

	const payload = getImagePayload(output);
	// A confidential-compute run has no middleware output URL; its loader is in context.
	const aoOutput = useAoOutput();
	const outputUrl = aoOutput ? AO_OUTPUT_URL : payload?.outputBlobUrl || getDirectOutputUrl(output) || jobOutputUrl || undefined;

	// The enclave encrypts the redacted image to a key only this browser holds, so
	// it can be shown here instead of handed over as an opaque .enc.
	const decrypted = useDecryptedOutput(outputUrl);
	const [objectUrl, setObjectUrl] = useState<string | null>(null);
	const [inputUrl, setInputUrl] = useState<string | null>(null);

	useEffect(() => {
		const blob = decrypted.output?.blob;
		if (!blob) return;
		const url = URL.createObjectURL(blob);
		setObjectUrl(url);
		return () => URL.revokeObjectURL(url);
	}, [decrypted.output]);

	// Object URL rather than a data: URI — a data URI for a 700 KB PNG is a ~1 MB
	// string on the JS heap, whereas this is a handle to browser-managed storage.
	useEffect(() => {
		const file = localFileRef.file;
		if (!file) return;
		const url = URL.createObjectURL(file);
		setInputUrl(url);
		return () => URL.revokeObjectURL(url);
	}, []);

	// Save the plaintext already decrypted for the preview, rather than fetching
	// the ciphertext again and leaving the user to decrypt it.
	const handleDownload = () => {
		const result = decrypted.output;
		if (!result) return;
		const url = URL.createObjectURL(result.blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = result.filename?.replace(/\.enc$/i, "") || "redacted.png";
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	};

	if (!outputUrl) {
		return (
			<Box sx={{ p: 3 }}>
				<Alert severity="warning">
					The enclave did not return a redacted image location
					(no <code>outputs.image.outputBlobUrl</code>, <code>outputs.direct.outputBlobUrl</code>
					{" "}or job output URL).
				</Alert>
			</Box>
		);
	}

	const detections = payload?.detections ?? {};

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
				<Typography variant="h5">Redacted image</Typography>
				<Button
					variant="contained"
					onClick={handleDownload}
					disabled={decrypted.status !== "ready"}
					startIcon={
						decrypted.status === "loading" ? (
							<CircularProgress size={16} color="inherit" />
						) : (
							<DownloadIcon />
						)
					}
				>
					{decrypted.status === "loading" ? "Decrypting…" : "Download redacted image"}
				</Button>
			</Box>

			<Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 2 }}>
				Decrypted in your browser with a key generated for this run — the key was
				wrapped to the attested secure environment and never left this device.
			</Typography>

			{decrypted.status === "loading" && (
				<Box sx={{ mb: 2 }}>
					<LinearProgress
						variant={decrypted.totalBytes ? "determinate" : "indeterminate"}
						value={
							decrypted.totalBytes
								? Math.min(100, (decrypted.receivedBytes / decrypted.totalBytes) * 100)
								: 0
						}
						sx={{ height: 6, borderRadius: 3 }}
					/>
					<Typography variant="caption" color="text.secondary">
						Fetching and decrypting the redacted image…
					</Typography>
				</Box>
			)}

			{payload?.error && (
				<Alert severity="error" sx={{ mb: 2 }}>
					{payload.error}
				</Alert>
			)}
			{decrypted.status === "error" && (
				<Alert
					severity="error"
					sx={{ mb: 2 }}
					action={
						<Button size="small" color="inherit" onClick={decrypted.retry}>
							Retry
						</Button>
					}
				>
					{decrypted.error}
				</Alert>
			)}

			{(Object.keys(detections).length > 0 ||
				payload?.redacted_regions !== undefined ||
				payload?.mask_mode ||
				payload?.conf !== undefined ||
				payload?.bytes !== undefined) && (
				<Box
					sx={{
						mb: 3,
						p: 2,
						border: "1px solid",
						borderColor: "divider",
						borderRadius: "12px",
						display: "flex",
						flexWrap: "wrap",
						gap: 3,
					}}
				>
					{payload?.redacted_regions !== undefined && (
						<Box>
							<Typography variant="caption" color="text.secondary" display="block">
								Regions redacted
							</Typography>
							<Typography variant="body2" fontWeight={600}>
								{payload.redacted_regions}
							</Typography>
						</Box>
					)}
					{payload?.mask_mode && (
						<Box>
							<Typography variant="caption" color="text.secondary" display="block">
								Plate method
							</Typography>
							<Typography variant="body2" fontWeight={600} sx={{ fontFamily: "monospace" }}>
								{payload.mask_mode}
							</Typography>
						</Box>
					)}
					{payload?.conf !== undefined && (
						<Box>
							<Typography variant="caption" color="text.secondary" display="block">
								Confidence
							</Typography>
							<Typography variant="body2" fontWeight={600} sx={{ fontFamily: "monospace" }}>
								{payload.conf}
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
					{Object.keys(detections).length > 0 && (
						<Box sx={{ flex: "1 1 100%" }}>
							<Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
								Detections by class
							</Typography>
							<Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
								{Object.entries(detections).map(([cls, count]) => (
									<Chip
										key={cls}
										size="small"
										label={`${cls}: ${count}`}
										sx={{ fontFamily: "monospace", fontSize: "0.72rem" }}
									/>
								))}
							</Box>
						</Box>
					)}
				</Box>
			)}

			<ImageCompare
				before={{
					label: "Before — original",
					src: inputUrl,
					caption: "Rendered locally from your selection — never sent anywhere",
					placeholder: "No local copy of the original to show.",
				}}
				after={{
					label: "After — redacted",
					src: objectUrl,
					caption: "Decrypted in this browser from the secure environment's output",
					placeholder:
						decrypted.status === "loading"
							? "Decrypting the redacted image…"
							: "The redacted image is not available yet.",
				}}
			/>

		</Box>
	);
};

export default ImageOutput;

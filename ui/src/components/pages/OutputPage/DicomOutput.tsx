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
import { getOutput } from "@/store/output/outputSlice";
import type { RootState } from "@/store/store";
import { getLocalDatasetPreviewRows } from "@/store/localDataset/localDatasetSlice";
import { localFileRef } from "@/store/localDataset/localFileRef";
import DicomViewer from "@/components/ReusableComponents/DicomViewer/DicomViewer";
import { readDicom } from "@/utils/dicom";
import { isSelectableTag } from "@/types/dicomTypes";
import type { DataSet as DicomDataSet } from "dicom-parser";
import ImageCompare from "@/components/ReusableComponents/ImageCompare/ImageCompare";
import { AO_OUTPUT_URL, useAoOutput } from "@/anamika/wizard/aoOutputContext";
import { useDecryptedOutput } from "@/components/ReusableComponents/OutputDecrypt/useDecryptedOutput";

// The TEE writes the de-identified DICOM back to blob storage, encrypted under a
// key this browser generated and wrapped to the attested enclave. outputBlobUrl
// is a BARE (unsigned) URL — the storage account has public access disabled — so
// the bytes come through the middleware's authenticated proxy, which only ever
// sees ciphertext. Decryption happens here, in a worker.
interface DicomManifestFile {
	error?: string | null;
	pixel_verification_status?: string;
	redacted_regions?: number;
	tags_touched?: number;
	tags_by_technique?: Record<string, number>;
}

interface DicomManifest {
	files?: DicomManifestFile[];
}

interface DicomOutputPayload {
	outputBlobUrl?: string;
	manifest?: DicomManifest;
}

const getDicomPayload = (output: unknown): DicomOutputPayload | undefined => {
	const outputs = (output as { outputs?: { dicom?: DicomOutputPayload } })?.outputs;
	return outputs?.dicom;
};

/**
 * Direct-upload runs write the encrypted result to `outputs.direct` (and report
 * it on the job) rather than `outputs.dicom`, because the container is the same
 * whatever the pipeline produced. The result is still a de-identified DICOM, so
 * this view is still the right one — it just has to look in both places. The
 * manifest is absent in that case, and every use of it is already optional.
 */
const getDirectOutputUrl = (output: unknown): string | undefined =>
	(output as { outputs?: { direct?: { outputBlobUrl?: string } } })?.outputs?.direct
		?.outputBlobUrl;

const DicomOutput = () => {
	const output = useSelector(getOutput);
	const previewRows = useSelector(getLocalDatasetPreviewRows);
	const jobOutputUrl = useSelector((state: RootState) => state.jobs.outputUrl);

	const payload = getDicomPayload(output);
	// A confidential-compute run has no middleware output URL; its loader is in context.
	const aoOutput = useAoOutput();
	const outputUrl = aoOutput ? AO_OUTPUT_URL : payload?.outputBlobUrl || getDirectOutputUrl(output) || jobOutputUrl || undefined;
	// Today's flow is always single-file; take the first entry if present.
	const manifestFile = payload?.manifest?.files?.[0];

	const inputTags = (previewRows?.[0] as Record<string, unknown>) ?? {};
	const [inputImage, setInputImage] = useState<string | null>(null);

	// The enclave encrypts the de-identified DICOM to a key only this browser
	// holds, so it can be decrypted here and shown as an image + tags rather than
	// handed over as an opaque .enc the user has to decrypt with a script.
	const decryptedOutput = useDecryptedOutput(outputUrl);
	const [outputImage, setOutputImage] = useState<string | null>(null);
	const [outputTags, setOutputTags] = useState<Record<string, unknown>>({});
	const [inputDataSet, setInputDataSet] = useState<DicomDataSet | null>(null);
	const [outputDataSet, setOutputDataSet] = useState<DicomDataSet | null>(null);
	const [renderError, setRenderError] = useState<string | null>(null);

	useEffect(() => {
		const blob = decryptedOutput.output?.blob;
		if (!blob) return;
		let cancelled = false;
		blob
			.arrayBuffer()
			.then((buf) => {
				if (cancelled) return;
				const { imageUrl, row, dataSet } = readDicom(buf);
				setOutputImage(imageUrl);
				setOutputTags(row as Record<string, unknown>);
				setOutputDataSet(dataSet);
				setRenderError(null);
			})
			.catch(() => {
				if (cancelled) return;
				// Decryption succeeded (the container is authenticated), so a failure
				// here is a DICOM parsing problem, not a key problem — say so.
				setRenderError(
					"The output decrypted correctly but could not be read as DICOM. It still downloads."
				);
			});
		return () => {
			cancelled = true;
		};
	}, [decryptedOutput.output]);

	// Re-render the originally uploaded DICOM locally — this needs no TEE
	// round-trip, just the file the user already has in the browser. The
	// input (un-de-identified PHI) is never fetched from blob storage.
	useEffect(() => {
		if (!localFileRef.file) return;
		let cancelled = false;
		localFileRef.file
			.arrayBuffer()
			.then((buf) => {
				if (cancelled) return;
				const parsed = readDicom(buf);
				setInputImage(parsed.imageUrl);
				setInputDataSet(parsed.dataSet);
			})
			.catch(() => {
				if (!cancelled) setInputImage(null);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	if (!outputUrl) {
		return (
			<Box sx={{ p: 3 }}>
				<Alert severity="warning">
					The enclave did not return an anonymised DICOM file
					(<code>outputs.dicom.outputBlobUrl</code> was missing).
				</Alert>
			</Box>
		);
	}

	const verified = manifestFile?.pixel_verification_status === "PASSED";

	// Compare the two tag sets rather than assuming what de-identification did.
	// Struck-through must mean GONE: most PHI tags are transformed, not deleted —
	// PatientID becomes a hash, AccessionNumber a token, PatientBirthDate a
	// generalised date — and striking those through claims data was removed when
	// it is still present in de-identified form.
	const hasValue = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== "";
	// Tags only: the pixel summary keys change whenever the pixels are redacted or
	// re-encoded, and counting them as "tags transformed" overstates the work.
	const removedTags = Object.keys(inputTags).filter(
		(key) => isSelectableTag(key) && hasValue(inputTags[key]) && !hasValue(outputTags[key])
	);
	const changedTags = Object.keys(outputTags).filter(
		(key) =>
			isSelectableTag(key) &&
			hasValue(outputTags[key]) &&
			hasValue(inputTags[key]) &&
			String(inputTags[key]) !== String(outputTags[key])
	);

	// Save the plaintext already decrypted for the preview, rather than fetching
	// the ciphertext again and leaving the user to run a decrypt script.
	const handleDownload = () => {
		const result = decryptedOutput.output;
		if (!result) return;
		const url = URL.createObjectURL(result.blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = result.filename?.replace(/\.enc$/i, "") || "deidentified.dcm";
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	};

	return (
		<Box sx={{ p: 3 }}>
			<Box
				sx={{
					display: "flex",
					alignItems: "center",
					justifyContent: "space-between",
					mb: 2,
					gap: 2,
					flexWrap: "wrap",
				}}
			>
				<Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
					<Typography variant="h5">De-identified DICOM</Typography>
					{manifestFile?.pixel_verification_status && (
						<Chip
							label={manifestFile.pixel_verification_status}
							color={verified ? "success" : "error"}
							size="small"
						/>
					)}
				</Box>
				<Button
					variant="contained"
					size="small"
					onClick={handleDownload}
					disabled={decryptedOutput.status !== "ready"}
					startIcon={
						decryptedOutput.status === "loading" ? (
							<CircularProgress size={16} color="inherit" />
						) : undefined
					}
				>
					{decryptedOutput.status === "loading"
						? "Decrypting…"
						: "Download de-identified DICOM"}
				</Button>
			</Box>

			<Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 2 }}>
				Decrypted in your browser with a key generated for this run — the key was
				wrapped to the attested secure environment and never left this device.
			</Typography>

			{decryptedOutput.status === "loading" && (
				<Box sx={{ mb: 2 }}>
					<LinearProgress
						variant={decryptedOutput.totalBytes ? "determinate" : "indeterminate"}
						value={
							decryptedOutput.totalBytes
								? Math.min(100, (decryptedOutput.receivedBytes / decryptedOutput.totalBytes) * 100)
								: 0
						}
						sx={{ height: 6, borderRadius: 3 }}
					/>
					<Typography variant="caption" color="text.secondary">
						Fetching and decrypting the de-identified DICOM…
					</Typography>
				</Box>
			)}

			{decryptedOutput.status === "error" && (
				<Alert
					severity="error"
					sx={{ mb: 2 }}
					action={
						<Button size="small" color="inherit" onClick={decryptedOutput.retry}>
							Retry
						</Button>
					}
				>
					{decryptedOutput.error}
				</Alert>
			)}

			{renderError && (
				<Alert severity="warning" sx={{ mb: 2 }}>
					{renderError}
				</Alert>
			)}

			{manifestFile?.error && (
				<Alert severity="error" sx={{ mb: 2 }}>
					{manifestFile.error}
				</Alert>
			)}

			{manifestFile && (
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
					<Box>
						<Typography variant="caption" color="text.secondary" display="block">
							Tags touched
						</Typography>
						<Typography variant="body2" fontWeight={600}>
							{manifestFile.tags_touched ?? "—"}
						</Typography>
					</Box>
					<Box>
						<Typography variant="caption" color="text.secondary" display="block">
							Redacted regions
						</Typography>
						<Typography variant="body2" fontWeight={600}>
							{manifestFile.redacted_regions ?? "—"}
						</Typography>
					</Box>
					{manifestFile.tags_by_technique && (
						<Box sx={{ flex: "1 1 100%" }}>
							<Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
								By technique
							</Typography>
							<Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
								{Object.entries(manifestFile.tags_by_technique).map(([technique, count]) => (
									<Chip key={technique} size="small" label={`${technique}: ${count}`} />
								))}
							</Box>
						</Box>
					)}
				</Box>
			)}

			<ImageCompare
				before={{
					label: "Before — original",
					src: inputImage,
					caption: "Rendered locally from your upload — never sent anywhere",
					placeholder: "No local copy of the original to show.",
				}}
				after={{
					label: "After — de-identified",
					src: outputImage,
					caption: "Decrypted in this browser from the secure environment's output",
					placeholder:
						decryptedOutput.status === "loading"
							? "Decrypting the de-identified DICOM…"
							: "The de-identified DICOM is not available yet.",
				}}
			/>

			{/* Tags below the images, so the two views line up column for column. */}
			<Box sx={{ mt: 3, display: "flex", gap: 2, flexWrap: "wrap", mb: 1 }}>
				{removedTags.length > 0 && (
					<Chip
						size="small"
						color="error"
						variant="outlined"
						label={`${removedTags.length} tag${removedTags.length === 1 ? "" : "s"} removed`}
					/>
				)}
				{changedTags.length > 0 && (
					<Chip
						size="small"
						color="success"
						variant="outlined"
						label={`${changedTags.length} tag${changedTags.length === 1 ? "" : "s"} transformed`}
					/>
				)}
			</Box>

			<Box
				sx={{
					display: "grid",
					gap: 2,
					gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
				}}
			>
				<DicomViewer
					imageUrl={null}
					tags={inputTags}
					highlightTags={removedTags}
					highlightTone="removed"
					showImage={false}
					dataSet={inputDataSet}
				/>
				<DicomViewer
					imageUrl={null}
					tags={outputTags}
					highlightTags={changedTags}
					highlightTone="transformed"
					showImage={false}
					dataSet={outputDataSet}
				/>
			</Box>

		</Box>
	);
};

export default DicomOutput;

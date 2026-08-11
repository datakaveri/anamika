import { useState, useEffect, useRef, useContext, useMemo } from "react";
import { useDispatch, useSelector } from "react-redux";
import { FormValuesContext } from "@/components/pages";
import {
	CardHeader,
	Container,
	Typography,
	Alert,
	Box,
	Paper,
	Switch,
	FormControlLabel,
	Button,
	Divider,
	CircularProgress,
} from "@mui/material";
import FileSelector from "@/components/ReusableComponents/FileSelector/FileSelector";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DownloadIcon from "@mui/icons-material/Download";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import LockIcon from "@mui/icons-material/Lock";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { getFormValues } from "@/store/pipeline/pipelineSlice";
import { sendBundleToTee } from "@/store/sendBundleToTee/sendBundleToTeeSlice";
import { sendJwtsToAuthBackend } from "@/store/sendJwtsToAuthBackend/sendJwtsToAuthBackendSlice";
import { selectAccessToken } from "@/store/auth/authSlice";
import {
	setSnackbarMessage,
	setSnackbarOpen,
	setSnackbarSeverity,
} from "@/store/snackbar/snackbarSlice";
import { AppDispatch, RootState } from "@/store/store";
import { encryptFilesThunk } from "@/store/encryption/thunks/encryptFilesThunk";
import { setUseGeneratedConfig, setValidationError } from "@/store/fileSelection/fileSelectionSlice";
import { useTeePublicKey } from "@/hooks/useTeePublicKey";
import type { FileMetadata } from "@/types/fileTypes";
import { formatFileSize, downloadFile, getErrorMessage, validateUrl } from "@/utils/fileUtils";
import { buildSkaldImageConfig, readSkaldImageState } from "@/utils/skaldImageConfig";
import { clearOutput } from "@/store/output/outputSlice";
import { getInputBlobUrl, getOutputContainerUrl, getKeyVaultUrl } from "@/store/blobUrls/blobUrlsSlice";
import {
	getLocalDatasetFormat,
	getLocalDatasetName,
	getLocalDatasetFileName,
} from "@/store/localDataset/localDatasetSlice";
import { localFileRef } from "@/store/localDataset/localFileRef";
import {
	getDirectUpload,
	setDirectUploadStatus,
	setDirectUploadSession,
	setDirectUploadProgress,
	setDirectUploadSucceeded,
	setDirectUploadError,
	setDirectUploadCancelled,
	setResumableUploadId,
	setDirectUploadRunId,
	restartDirectUpload,
} from "@/store/directUpload/directUploadSlice";
import {
	startDatasetUpload,
	fileMatchesRecord,
	type UploadHandle,
} from "@/components/ReusableComponents/DatasetUploadWorker/datasetUploadClient";
import DatasetUploadProgress from "@/components/ReusableComponents/DatasetUploadProgress/DatasetUploadProgress";
import { direct_upload, tee_url } from "@/environments/environments";
import { hashFileHead } from "@/utils/headPreview";
import { teePublicKeyFingerprint } from "@/utils/cryptoUtils";
import { getUsableToken, secondsUntilExpiry } from "@/utils/authStorage";
import {
	idbDelete,
	idbGetAll,
	idbPut,
	idbSafe,
	STORE_OUTPUT_KEYS,
	STORE_PENDING_UPLOADS,
} from "@/utils/idb";
import {
	ENCLAVE_DOWNLOAD_SENTINEL,
	ENCLAVE_NO_KEYVAULT,
	type PendingUploadRecord,
	type UploadStatusResponse,
} from "@/types/directUploadTypes";
import "../styles.scss";
import "./LocalFileSelector.scss";

const HISTORY_OUTPUT_MODE_KEY = "spider.historyOutputMode";
/** Run id of the current direct-upload run, so the Output page can find its key. */
export const DIRECT_RUN_ID_KEY = "spider.directRunId";

const LocalFileSelector = () => {
	const dispatch = useDispatch<AppDispatch>();
	const values = useContext(FormValuesContext);
	const formValues = useSelector(getFormValues);
	const isDPFlow = values?.operations?.includes("dp");
	const attestationState = useSelector((state: RootState) => state.attestationStatus);
	const bundleError = useSelector((state: RootState) => state.sendBundleToTee.error);
	const accessToken = useSelector(selectAccessToken);
	const jwtList = useSelector((state: RootState) => state.jwtManagement.jwtList);

	const encryptionState = useSelector((state: RootState) => state.encryption);
	const fileSelectionState = useSelector((state: RootState) => state.fileSelection);
	
	useTeePublicKey();

	const [configMetadata, setConfigMetadata] = useState<FileMetadata | null>(null);
	const blobUrl = useSelector(getInputBlobUrl);
	const keyVaultUrl = useSelector(getKeyVaultUrl);
	const outputContainerUrl = useSelector(getOutputContainerUrl);

	const configBufferRef = useRef<ArrayBuffer | null>(null);

	// --- Direct upload (dataset streamed to the enclave, no Azure blob) -------
	const directUpload = useSelector(getDirectUpload);
	const isDirectUpload = directUpload.enabled;
	const uploadHandleRef = useRef<UploadHandle | null>(null);
	const uploadStartedAtRef = useRef<number>(0);
	const [elapsedMs, setElapsedMs] = useState(0);
	const [resumeRecord, setResumeRecord] = useState<PendingUploadRecord | null>(null);
	const [resumeNotice, setResumeNotice] = useState<string | null>(null);
	const resumeInputRef = useRef<HTMLInputElement | null>(null);

	// DICOM has no per-column config. We still send a minimal config through the
	// same encrypt → send-bundle pipeline so the enclave receives a well-formed
	// bundle; the DICOM enclave de-identifies using its own policy and ignores
	// the technique fields a SKALD config would carry.
	const datasetFormat = useSelector(getLocalDatasetFormat);
	const datasetName = useSelector(getLocalDatasetName);
	const datasetFileName = useSelector(getLocalDatasetFileName);
	const isDicom = datasetFormat === "dicom";
	const isImage = datasetFormat === "image";

	// Image de-identification sends pipeline_config.json, built from the panel on
	// the previous step. buildSkaldImageConfig throws rather than emitting anything
	// the enclave would have to interpret — the fixed half (temp_dir, ocr, ...) is
	// not user-settable, by design.
	const imageConfig = useMemo(() => {
		const state = readSkaldImageState(values?.[values?.data_type]?.skald_image);
		const json = JSON.stringify(buildSkaldImageConfig(state));
		const bytes = new TextEncoder().encode(json);
		return {
			fileName: "pipeline_config.json",
			fileSize: bytes.byteLength,
			arrayBuffer: bytes.buffer as ArrayBuffer,
		};
	}, [values]);

	const dicomConfig = useMemo(() => {
		const json = JSON.stringify({
			data_type: datasetName || "dicom",
			dataset_name: datasetFileName || "",
			operations: ["dicom_deidentify"],
			format: "dicom",
		});
		const bytes = new TextEncoder().encode(json);
		return {
			fileName: "dicom-config.json",
			fileSize: bytes.byteLength,
			arrayBuffer: bytes.buffer as ArrayBuffer,
		};
	}, [datasetName, datasetFileName]);

	useEffect(() => {
		return () => {
			if (configBufferRef.current) {
				try {
					new Uint8Array(configBufferRef.current).fill(0);
				} catch {
				}
			}
		};
	}, []);


	// Tick a clock while uploading so throughput/ETA can be shown. Cheap, and only
	// runs for the duration of an active upload.
	useEffect(() => {
		const active =
			directUpload.status === "preparing" ||
			directUpload.status === "uploading" ||
			directUpload.status === "finalizing";
		if (!active) return;
		const id = window.setInterval(
			() => setElapsedMs(Date.now() - uploadStartedAtRef.current),
			500
		);
		return () => window.clearInterval(id);
	}, [directUpload.status]);

	/**
	 * Look for an upload interrupted by a reload.
	 *
	 * Three things have to line up before we offer to resume: the record must be
	 * within its TTL, the enclave session must still exist, and the enclave must
	 * still be holding the same RSA keypair. If the enclave was redeployed in the
	 * meantime it has a new key, the wrapped key from the original init is
	 * undecryptable, and the upload is dead no matter how many chunks arrived —
	 * so check the fingerprint here rather than discovering it at `complete`.
	 */
	useEffect(() => {
		if (!isDirectUpload || directUpload.status !== "idle" || !encryptionState.teePublicKey) {
			return;
		}
		let cancelled = false;

		(async () => {
			const records = await idbSafe(
				() => idbGetAll<PendingUploadRecord>(STORE_PENDING_UPLOADS),
				[] as PendingUploadRecord[]
			);
			const cutoff = Date.now() - direct_upload.sessionTtlMs;
			const fresh = records
				.filter((r) => r.updatedAt > cutoff)
				.sort((a, b) => b.updatedAt - a.updatedAt);

			// Anything past its TTL is unusable — drop it rather than leave key
			// material sitting in IndexedDB.
			await Promise.all(
				records
					.filter((r) => r.updatedAt <= cutoff)
					.map((r) => idbSafe(() => idbDelete(STORE_PENDING_UPLOADS, r.uploadId), undefined))
			);

			if (!fresh.length || cancelled) return;
			const candidate = fresh[0];

			const fingerprint = await teePublicKeyFingerprint(encryptionState.teePublicKey);
			if (fingerprint !== candidate.teeKeyFingerprint) {
				await idbSafe(() => idbDelete(STORE_PENDING_UPLOADS, candidate.uploadId), undefined);
				return;
			}

			try {
				const res = await fetch(
					`${tee_url.url}/enclave/upload/${candidate.uploadId}/status`,
					{ headers: { Authorization: `Bearer ${accessToken}` } }
				);
				if (!res.ok) {
					await idbSafe(() => idbDelete(STORE_PENDING_UPLOADS, candidate.uploadId), undefined);
					return;
				}
				const status: UploadStatusResponse = await res.json();
				if (cancelled) return;
				candidate.sentIndices = status.received_chunks ?? [];
				setResumeRecord(candidate);
				dispatch(setResumableUploadId(candidate.uploadId));
			} catch {
				/* enclave unreachable — just don't offer a resume */
			}
		})();

		return () => {
			cancelled = true;
		};
	}, [isDirectUpload, directUpload.status, encryptionState.teePublicKey, accessToken, dispatch]);

	const runDirectUpload = async (file: File, resume?: PendingUploadRecord) => {
		if (!encryptionState.teePublicKey) {
			dispatch(setDirectUploadError("The enclave's public key is not available yet."));
			return;
		}
		// Read the token at click time rather than using the one captured at
		// bootstrap: these tokens last 300 s, so the page may well have started
		// with one that has since expired.
		const token = getUsableToken(accessToken);
		if (!token) {
			dispatch(setDirectUploadError("Your session has expired — please sign in again."));
			return;
		}
		// Scale the requirement to the file. A flat 60 s was wrong: it refused a
		// 2 KB upload that needs about one second. Assume a pessimistic ~2 Mbps
		// upstream plus handshake overhead, and never demand more than 45 s —
		// beyond that the estimate says more about the link than the session, and
		// a per-chunk 401 with a clear message beats refusing to try.
		const remaining = secondsUntilExpiry(token);
		const needed = Math.min(45, 8 + file.size / 250_000);
		if (remaining !== null && remaining < needed) {
			dispatch(
				setDirectUploadError(
					`Your session expires in ${remaining}s, which is unlikely to cover a ` +
						`${formatFileSize(file.size)} upload. Sign in again, then retry.`
				)
			);
			return;
		}

		uploadStartedAtRef.current = Date.now();
		setElapsedMs(0);
		dispatch(setDirectUploadStatus("preparing"));

		const headDigest = resume?.headDigest ?? (await hashFileHead(file, direct_upload.previewBytes));
		const chunkDigests = resume ? [...resume.chunkDigests] : [];
		let record: PendingUploadRecord | null = null;

		const handle = startDatasetUpload(
			{
				file,
				format: (datasetFormat ?? "csv") as PendingUploadRecord["format"],
				teePublicKeyPem: encryptionState.teePublicKey,
				accessToken: token,
				teeBaseUrl: tee_url.url,
				chunkSize: direct_upload.chunkSize,
				retries: direct_upload.retries,
				chunkTimeoutMs: direct_upload.chunkTimeoutMs,
				resume: resume
					? {
							uploadId: resume.uploadId,
							baseIv: resume.baseIv,
							datasetKey: resume.datasetKey,
							outputKey: resume.outputKey,
							chunkDigests: resume.chunkDigests,
							alreadyReceived: resume.sentIndices,
							totalChunks: resume.totalChunks,
					  }
					: undefined,
			},
			{
				onSession: (session) => {
					dispatch(
						setDirectUploadSession({
							uploadId: session.uploadId,
							totalChunks: session.totalChunks,
							totalBytes: file.size,
						})
					);
					dispatch(setDirectUploadStatus("uploading"));

					record = {
						uploadId: session.uploadId,
						runId: session.uploadId,
						fileName: file.name,
						fileSize: file.size,
						fileLastModified: file.lastModified,
						format: (datasetFormat ?? "csv") as PendingUploadRecord["format"],
						headDigest,
						chunkSize: direct_upload.chunkSize,
						totalChunks: session.totalChunks,
						baseIv: session.baseIv,
						datasetKey: session.datasetKey,
						outputKey: session.outputKey,
						chunkDigests:
							chunkDigests.length === session.totalChunks
								? chunkDigests
								: new Array<string>(session.totalChunks).fill(""),
						sentIndices: resume?.sentIndices ?? [],
						teeKeyFingerprint: session.teeKeyFingerprint,
						createdAt: resume?.createdAt ?? Date.now(),
						updatedAt: Date.now(),
					};
					void idbSafe(() => idbPut(STORE_PENDING_UPLOADS, record), undefined);
					// The output key is what makes the result readable. Keyed by run id
					// so the Output page can find it after any number of navigations.
					void idbSafe(
						() =>
							idbPut(STORE_OUTPUT_KEYS, {
								runId: session.uploadId,
								key: session.outputKey,
								fileName: file.name,
								createdAt: Date.now(),
							}),
						undefined
					);
				},
				onChunkDone: (index, digestHex) => {
					if (!record) return;
					// Persist digests as they are produced. The final root hash covers
					// every chunk, including ones sent before a reload, so a digest that
					// isn't written down here cannot be recovered without re-reading the
					// whole file.
					record.chunkDigests[index] = digestHex;
					if (!record.sentIndices.includes(index)) record.sentIndices.push(index);
					record.updatedAt = Date.now();
					void idbSafe(() => idbPut(STORE_PENDING_UPLOADS, record), undefined);
				},
				onProgress: (progress) => {
					dispatch(
						setDirectUploadProgress({
							sentBytes: progress.sentBytes,
							chunkIndex: progress.chunkIndex,
						})
					);
					if (progress.sentBytes >= progress.totalBytes) {
						dispatch(setDirectUploadStatus("finalizing"));
					}
				},
			}
		);

		uploadHandleRef.current = handle;

		try {
			const result = await handle.promise;
			dispatch(setDirectUploadSucceeded({ datasetRef: result.datasetRef, bytes: result.bytes }));
			setResumeRecord(null);
			dispatch(setResumableUploadId(null));
			await idbSafe(() => idbDelete(STORE_PENDING_UPLOADS, result.uploadId), undefined);
		} catch (e) {
			if (e instanceof DOMException && e.name === "AbortError") {
				dispatch(setDirectUploadCancelled());
			} else {
				dispatch(setDirectUploadError(e instanceof Error ? e.message : "Upload failed"));
			}
		} finally {
			uploadHandleRef.current = null;
		}
	};

	const handleStartUpload = () => {
		const file = localFileRef.file;
		if (!file) {
			dispatch(
				setDirectUploadError(
					"The selected file is no longer available. Go back to the Data step and choose it again."
				)
			);
			return;
		}
		void runDirectUpload(file);
	};

	const handleCancelUpload = () => uploadHandleRef.current?.cancel();

	/**
	 * Resume onto a re-selected file.
	 *
	 * A File handle cannot survive a reload, so the user has to pick the file
	 * again. Verifying name + size + lastModified + head digest before resuming is
	 * not paranoia: every chunk is authenticated individually, so splicing chunks
	 * from a different file would pass AES-GCM on each one and only fail the root
	 * hash at `complete` — after the entire upload has been paid for.
	 */
	const handleResumeFileChosen = async (file: File) => {
		if (!resumeRecord) return;
		setResumeNotice(null);
		const matches = await fileMatchesRecord(
			file,
			resumeRecord,
			direct_upload.previewBytes,
			hashFileHead
		);
		if (!matches) {
			setResumeNotice(
				`That is not the same file. Select "${resumeRecord.fileName}" (${formatFileSize(
					resumeRecord.fileSize
				)}) to resume, or start a new upload.`
			);
			return;
		}
		localFileRef.file = file;
		const record = resumeRecord;
		setResumeRecord(null);
		await runDirectUpload(file, record);
	};

	const handleDiscardResume = async () => {
		if (resumeRecord) {
			await idbSafe(() => idbDelete(STORE_PENDING_UPLOADS, resumeRecord.uploadId), undefined);
		}
		setResumeRecord(null);
		setResumeNotice(null);
		dispatch(setResumableUploadId(null));
	};

	const handleRetryUpload = () => {
		// restart, not reset — reset would also clear the `enabled` flag and drop
		// the user out of direct-upload mode entirely.
		dispatch(restartDirectUpload());
	};

	const handleConfigLoad = async (
		arrayBuffer: ArrayBuffer,
		fileName: string
	) => {
		try {
			const decoder = new TextDecoder();
			const jsonString = decoder.decode(arrayBuffer);
			JSON.parse(jsonString);

			configBufferRef.current = arrayBuffer;

			setConfigMetadata({
				fileName,
				fileSize: arrayBuffer.byteLength,
				arrayBuffer,
			});
			dispatch(setValidationError(null));
		} catch (err) {
			dispatch(setValidationError(`Failed to parse config file: ${getErrorMessage(err) || "Invalid JSON"}`));
		}
	};

	const handleDownloadConfig = () => {
		if (!formValues) {
			dispatch(setValidationError("No config available to download"));
			return;
		}

		try {
			const configJson = JSON.stringify(formValues, null, 2);
			downloadFile(configJson, `pipeline-config-${Date.now()}.json`);
		} catch (err) {
			dispatch(setValidationError(`Failed to download config: ${getErrorMessage(err)}`));
		}
	};

	const handleConfigSourceToggle = (
		event: React.ChangeEvent<HTMLInputElement>
	) => {
		dispatch(setUseGeneratedConfig(event.target.checked));
		dispatch(setValidationError(null));
	};



	// In direct mode the enclave already holds the dataset, so the bundle carries
	// a reference to it instead of an Azure URL, and neither a key vault nor an
	// output container applies. The bundle SHAPE is unchanged — only the values
	// differ — so the encryption worker, the bundle format, and the send path all
	// stay exactly as they are. The enclave branches on the URL scheme.
	const effectiveBlobUrl = isDirectUpload ? directUpload.datasetRef ?? "" : blobUrl;
	const effectiveKeyVaultUrl = isDirectUpload ? ENCLAVE_NO_KEYVAULT : keyVaultUrl;
	const effectiveOutputContainerUrl = isDirectUpload
		? ENCLAVE_DOWNLOAD_SENTINEL
		: outputContainerUrl;

	const handleEncrypt = async () => {
		if (!isDicom && !isImage && !(fileSelectionState.useGeneratedConfig ? formValues : configMetadata)) {
			dispatch(setValidationError("Please provide configuration before encrypting"));
			return;
		}

		if (isDirectUpload && !directUpload.datasetRef) {
			dispatch(setValidationError("Upload the dataset to the enclave first"));
			return;
		}

		if (!effectiveBlobUrl.trim()) {
			dispatch(setValidationError("Please provide blob URL"));
			return;
		}

		if (!effectiveKeyVaultUrl.trim()) {
			dispatch(setValidationError("Please provide key vault URL"));
			return;
		}

		if (!effectiveOutputContainerUrl.trim()) {
			dispatch(setValidationError("Please provide output container URL"));
			return;
		}

		if (!validateUrl(effectiveBlobUrl)) {
			dispatch(setValidationError("Invalid blob URL format"));
			return;
		}
		if (!validateUrl(effectiveKeyVaultUrl)) {
			dispatch(setValidationError("Invalid key vault URL format"));
			return;
		}
		if (!validateUrl(effectiveOutputContainerUrl)) {
			dispatch(setValidationError("Invalid output container URL format"));
			return;
		}

		const configFile = isDicom
			? dicomConfig
			: isImage
			? imageConfig
			: fileSelectionState.useGeneratedConfig
			? {
				fileName: 'generated-config.json',
				fileSize: new TextEncoder().encode(JSON.stringify(formValues)).byteLength,
				arrayBuffer: new TextEncoder().encode(JSON.stringify(formValues)).buffer
			}
			: configMetadata!;

		try {
			await dispatch(encryptFilesThunk({
				config: configFile,
				blobUrl: effectiveBlobUrl.trim(),
				keyVaultUrl: effectiveKeyVaultUrl.trim(),
				outputContainerUrl: effectiveOutputContainerUrl.trim(),
				teePublicKey: encryptionState.teePublicKey,
			})).unwrap();
		} catch (err) {
			// Error handling is done by Redux
		}
	};

	const handleDownloadBundle = () => {
		if (encryptionState.encryptedBundle) {
			const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
			downloadFile(encryptionState.encryptedBundle, `encrypted-bundle-${timestamp}.json`);
		}
	};

	const handleSendToTee = async () => {
		try {
			// The upload id doubles as the run id: the enclave already has it, it is
			// unique per session, and it is what the output container's AAD is bound
			// to. Persisted so the Output page can find the matching decryption key
			// even after a reload, when Redux state is gone.
			if (isDirectUpload && directUpload.uploadId) {
				dispatch(setDirectUploadRunId(directUpload.uploadId));
				sessionStorage.setItem(DIRECT_RUN_ID_KEY, directUpload.uploadId);
			}
			// Read at call time: the bundle is sent minutes after the page loaded,
			// and these tokens live 300 s.
			const bundleToken = getUsableToken(accessToken);
			if (encryptionState.encryptedBundleObject) {
				await dispatch(
					sendBundleToTee({
						bundle: encryptionState.encryptedBundleObject,
						accessToken: bundleToken,
					})
				).unwrap();
			} else if (encryptionState.encryptedBundle) {
				const parsedBundle = JSON.parse(encryptionState.encryptedBundle);
				await dispatch(
					sendBundleToTee({ bundle: parsedBundle, accessToken: bundleToken })
				).unwrap();
			}
			if (accessToken) {
				dispatch(
					sendJwtsToAuthBackend({
						accessToken,
						jwts: jwtList.map((e) => e.token),
					})
				).unwrap().catch((err) => {
					dispatch(setSnackbarMessage(String(err || "Failed to send JWTs to auth backend")));
					dispatch(setSnackbarSeverity("warning"));
					dispatch(setSnackbarOpen(true));
				});
			}
			sessionStorage.removeItem(HISTORY_OUTPUT_MODE_KEY);
			dispatch(clearOutput());
			dispatch(incrementByAmount(isDPFlow ? 10 : 9));
		} catch (err) {
			// Error handling is done by the slice
		}
	};

	const isAttestationVerified = attestationState.status === 'verified';
	const currentConfig: { fileName: string; fileSize: number } | null = isDicom
		? { fileName: dicomConfig.fileName, fileSize: dicomConfig.fileSize }
		: isImage
		? { fileName: imageConfig.fileName, fileSize: imageConfig.fileSize }
		: fileSelectionState.useGeneratedConfig
		? {
			fileName: 'generated-config.json',
			fileSize: formValues ? new TextEncoder().encode(JSON.stringify(formValues)).byteLength : 0,
		}
		: configMetadata ? { fileName: configMetadata.fileName, fileSize: configMetadata.fileSize } : null;

	const configReady =
		isDicom || isImage || Boolean(fileSelectionState.useGeneratedConfig ? formValues : configMetadata);

	const allInputsReady = Boolean(
		configReady &&
		effectiveBlobUrl.trim() &&
		effectiveKeyVaultUrl.trim() &&
		effectiveOutputContainerUrl.trim() &&
		validateUrl(effectiveBlobUrl) &&
		validateUrl(effectiveKeyVaultUrl) &&
		validateUrl(effectiveOutputContainerUrl)
	);

	return (
		<div className="formComponent local-file-selector__wrapper">
			<Container maxWidth="lg" className="local-file-selector__container">
				<Paper elevation={3} className="local-file-selector__section">
					<CardHeader title="Secure File Encryption" />
					<Box className="local-file-selector__content">
						<Typography variant="body1" className="local-file-selector__description">
							Provide the required URLs and configuration for secure encryption.
						</Typography>

						<Divider className="local-file-selector__divider" />

						<Box className="local-file-selector__config-section">
							<Typography variant="h6" className="local-file-selector__config-title">
								Pipeline Configuration
							</Typography>

							{isImage ? (
								<Alert severity="info" className="local-file-selector__config-alert">
									pipeline_config.json is generated from the Image De-identification panel.
									Paths, OCR and model settings are fixed by the enclave and are not
									configurable.
								</Alert>
							) : isDicom ? (
								<Alert severity="info" className="local-file-selector__config-alert">
									A minimal DICOM config is generated automatically — no pipeline
									configuration is needed. The file is de-identified inside the enclave.
								</Alert>
							) : (
							<Paper elevation={1} className="local-file-selector__config-paper">
								<Box className="local-file-selector__config-header">
									<Typography variant="subtitle1">
										Configuration Source
									</Typography>
									<FormControlLabel
										control={
											<Switch
												checked={fileSelectionState.useGeneratedConfig}
												onChange={handleConfigSourceToggle}
											/>
										}
										label={
											fileSelectionState.useGeneratedConfig
												? "Use Generated Config"
												: "Use Uploaded Config"
										}
									/>
								</Box>

								{fileSelectionState.useGeneratedConfig ? (
									<Box>
										<Typography variant="body2" color="text.secondary" className="local-file-selector__config-description">
											Using the configuration generated from your pipeline settings
											in the Summary step.
										</Typography>
										<Button
											variant="outlined"
											startIcon={<DownloadIcon />}
											onClick={handleDownloadConfig}
											fullWidth
											className="local-file-selector__download-config-button"
										>
											Download Generated Config
										</Button>
									</Box>
								) : (
									<FileSelector
										label="Upload Custom Config"
										description="Upload a custom pipeline configuration JSON file"
										accept=".json"
										onFileLoad={handleConfigLoad}
										required
									/>
								)}
							</Paper>
							)}

							{!fileSelectionState.useGeneratedConfig && configMetadata && (
								<Alert severity="success" className="local-file-selector__config-alert">
									Config file loaded: {configMetadata.fileName} ({formatFileSize(configMetadata.fileSize)})
								</Alert>
							)}
						</Box>

						{isDirectUpload && (
							<Box sx={{ mt: 2 }}>
								<Typography variant="h6" gutterBottom>
									Dataset Upload
								</Typography>

								{resumeRecord && directUpload.status === "idle" && (
									<Alert
										severity="warning"
										sx={{ mb: 2 }}
										action={
											<Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
												<Button
													size="small"
													variant="contained"
													color="warning"
													onClick={() => resumeInputRef.current?.click()}
												>
													Resume
												</Button>
												<Button size="small" color="inherit" onClick={handleDiscardResume}>
													Discard
												</Button>
											</Box>
										}
									>
										<strong>Interrupted upload found</strong> —{" "}
										{resumeRecord.sentIndices.length} of {resumeRecord.totalChunks} chunks
										already reached the enclave. Re-select{" "}
										<strong>{resumeRecord.fileName}</strong> to continue where it stopped.
										{resumeNotice && (
											<Typography variant="caption" color="error" display="block" sx={{ mt: 0.5 }}>
												{resumeNotice}
											</Typography>
										)}
									</Alert>
								)}

								<input
									ref={resumeInputRef}
									type="file"
									hidden
									onChange={(e) => {
										const file = e.target.files?.[0];
										e.target.value = "";
										if (file) void handleResumeFileChosen(file);
									}}
								/>

								{directUpload.status === "idle" && !resumeRecord && (
									<>
										<Alert severity="info" sx={{ mb: 2 }}>
											Your dataset is encrypted here in the browser and streamed to the
											enclave in {formatFileSize(direct_upload.chunkSize)} chunks. The
											encryption key is wrapped with the enclave's attested public key, so
											nothing in between can read it.
										</Alert>
										<Button
											variant="contained"
											size="large"
											fullWidth
											startIcon={<LockIcon />}
											onClick={handleStartUpload}
											disabled={!isAttestationVerified || !encryptionState.teePublicKey.trim()}
										>
											Encrypt &amp; Upload Dataset
										</Button>
										{!isAttestationVerified && (
											<Typography
												variant="caption"
												color="text.secondary"
												sx={{ display: "block", mt: 1 }}
											>
												Waiting for attestation — the dataset can only be encrypted once the
												enclave's identity has been verified.
											</Typography>
										)}
									</>
								)}

								<DatasetUploadProgress
									status={directUpload.status}
									sentBytes={directUpload.sentBytes}
									totalBytes={directUpload.totalBytes}
									chunkIndex={directUpload.chunkIndex}
									totalChunks={directUpload.totalChunks}
									error={directUpload.error}
									elapsedMs={elapsedMs}
									onCancel={handleCancelUpload}
									onRetry={handleRetryUpload}
								/>
							</Box>
						)}

						{fileSelectionState.validationError && (
							<Alert severity="error" className="local-file-selector__validation-alert">
								{fileSelectionState.validationError}
							</Alert>
						)}

						{encryptionState.keyExtractionError && (
							<Alert severity="error" className="local-file-selector__validation-alert">
								{encryptionState.keyExtractionError}
							</Alert>
						)}

						{encryptionState.encryptionError && (
							<Alert severity="error" className="local-file-selector__validation-alert">
								{encryptionState.encryptionError}
							</Alert>
						)}

						{(currentConfig || effectiveBlobUrl || effectiveKeyVaultUrl || effectiveOutputContainerUrl) && (
							<Paper elevation={0} className="local-file-selector__selected-files-paper">
								<Typography variant="subtitle2" className="local-file-selector__selected-files-title">
									Configuration Summary:
								</Typography>
								{currentConfig && (
									<Typography variant="body2" color="text.secondary">
										• Config: {currentConfig.fileName} ({formatFileSize(currentConfig.fileSize)})
									</Typography>
								)}
								{isDirectUpload ? (
									<>
										<Typography variant="body2" color="text.secondary">
											• Input: uploaded directly to the enclave
											{directUpload.datasetRef ? ` (${directUpload.datasetRef})` : " — not uploaded yet"}
										</Typography>
										<Typography variant="body2" color="text.secondary">
											• Output: encrypted for download in this browser (no storage container)
										</Typography>
									</>
								) : (
									<>
										{blobUrl && (
											<Typography variant="body2" color="text.secondary">
												• Blob URL: {blobUrl}
											</Typography>
										)}
										{keyVaultUrl && (
											<Typography variant="body2" color="text.secondary">
												• Key Vault URL: {keyVaultUrl}
											</Typography>
										)}
										{outputContainerUrl && (
											<Typography variant="body2" color="text.secondary">
												• Output Container URL: {outputContainerUrl}
											</Typography>
										)}
									</>
								)}
							</Paper>
						)}

						{allInputsReady && !encryptionState.encryptedBundle && (
							<Box className="local-file-selector__encrypt-section">
								{!isAttestationVerified && (
									<Alert severity="warning" className="local-file-selector__attestation-warning">
										MAA Attestation must be verified before encryption can proceed.
									</Alert>
								)}
								<Button
									variant="contained"
									size="large"
									fullWidth
									startIcon={encryptionState.isEncrypting ? <CircularProgress size={20} /> : <LockIcon />}
									onClick={handleEncrypt}
									disabled={encryptionState.isEncrypting || !encryptionState.teePublicKey.trim() || !isAttestationVerified}
									className="local-file-selector__encrypt-button"
								>
									{encryptionState.isEncrypting ? 'Encrypting...' : 'Encrypt Files'}
								</Button>
							</Box>
						)}

						{encryptionState.encryptedBundle && (
							<Alert severity="success" icon={<CheckCircleIcon />} className="local-file-selector__encryption-success">
								<Typography variant="body2" fontWeight="medium" gutterBottom>
									Encryption Successful!
								</Typography>
								<Typography variant="body2" color="text.secondary">
									Bundle size: {formatFileSize(encryptionState.bundleSize || 0)}
								</Typography>
							</Alert>
						)}

					</Box>
				</Paper>

				{bundleError && (
					<Alert severity="error" className="local-file-selector__validation-alert">
						{bundleError}
					</Alert>
				)}

				<Box className="local-file-selector__navigation">
					<CustomButton
						onClick={() => dispatch(decrement())}
						startIcon={<ArrowBackIcon />}
					>
						Previous
					</CustomButton>
					<Box className="local-file-selector__navigation-right">
						{encryptionState.encryptedBundle && (
							<>
								<Button
									variant="contained"
									size="large"
									startIcon={<DownloadIcon />}
									onClick={handleDownloadBundle}
									color="success"
									className="local-file-selector__download-button"
								>
									Download Bundle
								</Button>
								<Button
									variant="contained"
									size="large"
									startIcon={<CloudUploadIcon />}
									onClick={handleSendToTee}
									color="primary"
									className="local-file-selector__send-button"
								>
									Send to TEE
								</Button>
							</>
						)}
					</Box>
				</Box>
			</Container>
		</div>
	);
};

export default LocalFileSelector;

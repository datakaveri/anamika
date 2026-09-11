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
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { getFormValues } from "@/store/pipeline/pipelineSlice";
import { sendJwtsToAuthBackend } from "@/store/sendJwtsToAuthBackend/sendJwtsToAuthBackendSlice";
import { selectAccessToken } from "@/store/auth/authSlice";
import {
	setSnackbarMessage,
	setSnackbarOpen,
	setSnackbarSeverity,
} from "@/store/snackbar/snackbarSlice";
import { AppDispatch, RootState } from "@/store/store";
import { submitJob } from "@/store/jobs/thunks/submitJob";
import {
	setCurrentJob,
	setSubmitting,
	setSubmitError,
	setRunConsented,
	selectRunConsented,
} from "@/store/jobs/jobsSlice";
import { fetchAttestation } from "@/store/fleet/fleetSlice";
import { JOB_APPLICATION, type JobApplication } from "@/types/jobTypes";
import { setUseGeneratedConfig, setValidationError } from "@/store/fileSelection/fileSelectionSlice";
import type { FileMetadata } from "@/types/fileTypes";
import { formatFileSize, downloadFile, getErrorMessage, validateUrl } from "@/utils/fileUtils";
import { buildSkaldImageConfig, readSkaldImageState } from "@/utils/skaldImageConfig";
import { buildDicomConfig } from "@/utils/dicomConfig";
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
	setResumableJobId,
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
	const submitError = useSelector((state: RootState) => state.jobs.submitError);
	const isSubmitting = useSelector((state: RootState) => state.jobs.submitting);
	const runConsented = useSelector(selectRunConsented);
	const fleet = useSelector((state: RootState) => state.fleet);
	const fleetStatus = fleet.status;
	const accessToken = useSelector(selectAccessToken);
	const jwtList = useSelector((state: RootState) => state.jwtManagement.jwtList);

	const encryptionState = useSelector((state: RootState) => state.encryption);
	const fileSelectionState = useSelector((state: RootState) => state.fileSelection);
	
	// The submit button cannot do anything without a verified fleet, so attest it
	// as soon as this step is reachable rather than at click time — verification
	// is several JWKS round trips and should not sit inside the click.
	useEffect(() => {
		if (fleetStatus === "idle") {
			dispatch(fetchAttestation());
		}
	}, [dispatch, fleetStatus]);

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
	// Auto-run must not start a fresh job while an interrupted upload is still
	// resumable, and the scan for one is async — so it waits on this rather than
	// racing the IndexedDB read.
	const [resumeScanDone, setResumeScanDone] = useState(false);
	const [resumeNotice, setResumeNotice] = useState<string | null>(null);
	const resumeInputRef = useRef<HTMLInputElement | null>(null);

	// DICOM has no per-column config, but it does have a de-identification policy
	// — tag groups, pixel-text redaction, private tags — set on the previous step
	// and carried in the same encrypt → send-bundle pipeline as every other flow.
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

	// Mirrors imageConfig: built from the panel on the previous step, and
	// buildDicomConfig throws rather than emitting a policy the enclave would
	// have to interpret. The fixed half (paths, the UID crosswalk and
	// recognised-text switches) is not user-settable, by design.
	const dicomConfig = useMemo(() => {
		// buildDicomConfig throws on a policy the enclave could not honour, and at
		// least one such state is reachable from the panel (shift dates by 0 days).
		// Rendering is not the place to raise it: this runs on every keystroke, and
		// throwing here white-screens the Encryption step instead of showing the
		// message the panel already displays. Report it as "no config yet" and let
		// configReady keep the submit button disabled until the user fixes it.
		try {
			const json = JSON.stringify(
				buildDicomConfig(
					values?.[values?.data_type],
					datasetName || "dicom",
					datasetFileName || ""
				)
			);
			const bytes = new TextEncoder().encode(json);
			return {
				fileName: "dicom-config.json",
				fileSize: bytes.byteLength,
				arrayBuffer: bytes.buffer as ArrayBuffer,
				error: null as string | null,
			};
		} catch (e) {
			return {
				fileName: "dicom-config.json",
				fileSize: 0,
				arrayBuffer: null,
				error: e instanceof Error ? e.message : "The DICOM configuration is not valid.",
			};
		}
	}, [values, datasetName, datasetFileName]);

	/**
	 * Which enclave application the middleware should dispatch this job to.
	 *
	 * The middleware treats this as an allow-list, so an unrecognised value is
	 * rejected at job creation rather than failing later inside an enclave.
	 */
	const jobApplication: JobApplication = isDPFlow
		? JOB_APPLICATION.DP
		: isDicom
		? JOB_APPLICATION.SKALD_DICOM
		: isImage
		? JOB_APPLICATION.SKALD_IMAGE
		: JOB_APPLICATION.SKALD;

	/**
	 * The pipeline config as bytes, from whichever of the four sources applies.
	 *
	 * Returns null when the user has not supplied one yet — job creation needs it,
	 * since config_ciphertext is part of the POST /jobs body.
	 */
	const getConfigBuffer = (): ArrayBuffer | null => {
		if (isDicom) return dicomConfig.arrayBuffer;
		if (isImage) return imageConfig.arrayBuffer;
		if (fileSelectionState.useGeneratedConfig) {
			if (!formValues) return null;
			return new TextEncoder().encode(JSON.stringify(formValues)).buffer as ArrayBuffer;
		}
		return configMetadata?.arrayBuffer ?? null;
	};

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
		if (!isDirectUpload || directUpload.status !== "idle") {
			// Blob mode has no chunked upload to resume, so there is nothing for
			// auto-run to wait on.
			if (!isDirectUpload) setResumeScanDone(true);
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
					.map((r) => idbSafe(() => idbDelete(STORE_PENDING_UPLOADS, r.jobId), undefined))
			);

			if (!fresh.length || cancelled) return;
			const candidate = fresh[0];

			// No enclave-keypair check any more. The job's data key was wrapped for
			// every enclave in the fleet at submit time, so a redeployed or rotated
			// individual enclave no longer invalidates an in-flight upload — the
			// scheduler simply dispatches to one of the others. The job either still
			// exists server-side or it does not, and /upload/status is what answers
			// that.
			try {
				const res = await fetch(
					`${tee_url.url}/jobs/${candidate.jobId}/upload/status`,
					{ headers: { Authorization: `Bearer ${accessToken}` } }
				);
				if (!res.ok) {
					await idbSafe(() => idbDelete(STORE_PENDING_UPLOADS, candidate.jobId), undefined);
					return;
				}
				const status: UploadStatusResponse = await res.json();
				if (cancelled) return;
				// Trust the server's list, not the local one: chunks may have landed
				// after the last IndexedDB write, and re-sending one is wasteful where
				// skipping one is fatal at the digest root.
				candidate.sentIndices = status.received_chunks ?? [];
				setResumeRecord(candidate);
				dispatch(setResumableJobId(candidate.jobId));
			} catch {
				/* middleware unreachable — just don't offer a resume */
			}
		})().finally(() => {
			if (!cancelled) setResumeScanDone(true);
		});

		return () => {
			cancelled = true;
		};
	}, [isDirectUpload, directUpload.status, accessToken, dispatch]);

	/**
	 * Create the job, then stream the dataset into it.
	 *
	 * The order is forced by the crypto, not by preference. Every chunk's AAD is
	 * bound to the job id, and the job id does not exist until POST /jobs has
	 * answered — so the job must be created before a single byte can be
	 * encrypted. That in turn means the config has to be ready here, because
	 * config_ciphertext is part of job creation.
	 */
	const runDirectUpload = async (file: File, resume?: PendingUploadRecord): Promise<boolean> => {
		// Read the token at click time rather than using the one captured at
		// bootstrap: these tokens last 300 s, so the page may well have started
		// with one that has since expired.
		const token = getUsableToken(accessToken);
		if (!token) {
			dispatch(setDirectUploadError("Your session has expired — please sign in again."));
			return false;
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
			return false;
		}

		uploadStartedAtRef.current = Date.now();
		setElapsedMs(0);
		dispatch(setDirectUploadStatus("preparing"));

		const headDigest = resume?.headDigest ?? (await hashFileHead(file, direct_upload.previewBytes));

		let jobId: string;
		let datasetKey: CryptoKey;
		let outputKey: CryptoKey;
		let baseIv: number[];
		let urlsCiphertext: PendingUploadRecord["urlsCiphertext"];
		let totalChunks: number;
		let chunkDigests: string[];

		if (resume) {
			jobId = resume.jobId;
			datasetKey = resume.datasetKey;
			outputKey = resume.outputKey;
			baseIv = resume.baseIv;
			urlsCiphertext = resume.urlsCiphertext;
			totalChunks = resume.totalChunks;
			chunkDigests = [...resume.chunkDigests];
		} else {
			const configBuffer = getConfigBuffer();
			if (!configBuffer) {
				dispatch(
					setDirectUploadError(
						"Provide the pipeline configuration before uploading — it is encrypted into the job."
					)
				);
				return false;
			}

			try {
				dispatch(setSubmitting(true));
				const submitted = await submitJob({
					application: jobApplication,
					ingestMode: "upload",
					configBuffer,
					filename: file.name,
					format: datasetFormat ?? "csv",
					// blobUrl is overwritten with enclave://upload/<job_id> inside
					// submitJob, once the id exists.
					urls: {
						blobUrl: "",
						keyVaultUrl: ENCLAVE_NO_KEYVAULT,
						outputContainerUrl: ENCLAVE_DOWNLOAD_SENTINEL,
					},
					middleware: fleet.middleware,
				});

				jobId = submitted.job.job_id;
				datasetKey = submitted.material.datasetKey;
				outputKey = submitted.material.outputKey;
				baseIv = Array.from(submitted.material.baseIv);
				urlsCiphertext = submitted.urlsCiphertext!;
				totalChunks = Math.max(1, Math.ceil(file.size / direct_upload.chunkSize));
				chunkDigests = new Array<string>(totalChunks).fill("");

				dispatch(setCurrentJob({ jobId, state: submitted.job.state }));

				// The output key is what makes the result readable, and the pipeline
				// runs for minutes — park it before the upload starts so a reload
				// mid-run cannot orphan the output.
				await idbSafe(
					() =>
						idbPut(STORE_OUTPUT_KEYS, {
							runId: jobId,
							key: submitted.material.outputKey,
							createdAt: Date.now(),
						}),
					undefined
				);
				sessionStorage.setItem(DIRECT_RUN_ID_KEY, jobId);
			} catch (e) {
				const message = e instanceof Error ? e.message : "Could not create the job";
				dispatch(setSubmitError(message));
				dispatch(setDirectUploadError(message));
				return false;
			}
		}

		let record: PendingUploadRecord | null = null;

		const handle = startDatasetUpload(
			{
				file,
				format: (datasetFormat ?? "csv") as PendingUploadRecord["format"],
				jobId,
				datasetKey,
				baseIv,
				urlsCiphertext,
				accessToken: token,
				teeBaseUrl: tee_url.url,
				chunkSize: resume?.chunkSize ?? direct_upload.chunkSize,
				retries: direct_upload.retries,
				chunkTimeoutMs: direct_upload.chunkTimeoutMs,
				resume: resume
					? {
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
							jobId: session.jobId,
							totalChunks: session.totalChunks,
							totalBytes: file.size,
						})
					);
					dispatch(setDirectUploadStatus("uploading"));

					record = {
						jobId: session.jobId,
						fileName: file.name,
						fileSize: file.size,
						fileLastModified: file.lastModified,
						format: (datasetFormat ?? "csv") as PendingUploadRecord["format"],
						headDigest,
						chunkSize: resume?.chunkSize ?? direct_upload.chunkSize,
						totalChunks: session.totalChunks,
						baseIv,
						datasetKey,
						outputKey,
						chunkDigests:
							chunkDigests.length === session.totalChunks
								? chunkDigests
								: new Array<string>(session.totalChunks).fill(""),
						sentIndices: resume?.sentIndices ?? [],
						urlsCiphertext,
						createdAt: resume?.createdAt ?? Date.now(),
						updatedAt: Date.now(),
					};
					void idbSafe(() => idbPut(STORE_PENDING_UPLOADS, record), undefined);
				},
				onChunkDone: (index, digestHex) => {
					if (!record) return;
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
			dispatch(setDirectUploadSucceeded());
			dispatch(setCurrentJob({ jobId: result.jobId, state: result.state as never }));
			setResumeRecord(null);
			dispatch(setResumableJobId(null));
			await idbSafe(() => idbDelete(STORE_PENDING_UPLOADS, result.jobId), undefined);
			// The job is queued and already keyed. The browser is done — the
			// middleware attests the processing enclave itself at dispatch.
			return true;
		} catch (e) {
			if (e instanceof DOMException && e.name === "AbortError") {
				dispatch(setDirectUploadCancelled());
			} else {
				dispatch(setDirectUploadError(e instanceof Error ? e.message : "Upload failed"));
			}
			return false;
		} finally {
			uploadHandleRef.current = null;
		}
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
			await idbSafe(() => idbDelete(STORE_PENDING_UPLOADS, resumeRecord.jobId), undefined);
		}
		setResumeRecord(null);
		setResumeNotice(null);
		dispatch(setResumableJobId(null));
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



	// Blob mode points the enclave at real Azure URLs. Direct mode has none: the
	// dataset arrives through the middleware's spool, there is no key vault, and
	// the output comes back to this browser rather than to a container. The
	// enclave branches on the URL scheme, so the shape stays identical either way.
	const effectiveBlobUrl = isDirectUpload ? "" : blobUrl;
	const effectiveKeyVaultUrl = isDirectUpload ? ENCLAVE_NO_KEYVAULT : keyVaultUrl;
	const effectiveOutputContainerUrl = isDirectUpload
		? ENCLAVE_DOWNLOAD_SENTINEL
		: outputContainerUrl;

	const handleDownloadConfigJson = () => {
		if (!formValues) {
			dispatch(setValidationError("No config available to download"));
			return;
		}
		try {
			downloadFile(JSON.stringify(formValues, null, 2), `pipeline-config-${Date.now()}.json`);
		} catch (err) {
			dispatch(setValidationError(`Failed to download config: ${getErrorMessage(err)}`));
		}
	};

	/**
	 * Validate everything job creation needs. Returns the config bytes, or null
	 * after dispatching the reason it cannot proceed.
	 */
	const validateForSubmit = (): ArrayBuffer | null => {
		const configBuffer = getConfigBuffer();
		if (!configBuffer) {
			dispatch(setValidationError("Please provide configuration before submitting"));
			return null;
		}

		if (!isDirectUpload) {
			// Only blob mode has user-supplied URLs to check. Direct mode's are
			// sentinels this code sets itself.
			if (!effectiveBlobUrl.trim()) {
				dispatch(setValidationError("Please provide blob URL"));
				return null;
			}
			if (!effectiveKeyVaultUrl.trim()) {
				dispatch(setValidationError("Please provide key vault URL"));
				return null;
			}
			if (!effectiveOutputContainerUrl.trim()) {
				dispatch(setValidationError("Please provide output container URL"));
				return null;
			}
			if (!validateUrl(effectiveBlobUrl)) {
				dispatch(setValidationError("Invalid blob URL format"));
				return null;
			}
			if (!validateUrl(effectiveKeyVaultUrl)) {
				dispatch(setValidationError("Invalid key vault URL format"));
				return null;
			}
			if (!validateUrl(effectiveOutputContainerUrl)) {
				dispatch(setValidationError("Invalid output container URL format"));
				return null;
			}
		}

		return configBuffer;
	};

	/**
	 * Submit the job.
	 *
	 * Direct mode does job creation inside runDirectUpload, because the upload
	 * cannot start until the job id exists. Blob mode has nothing to upload, so
	 * the job queues the moment it is created.
	 *
	 * Either way the browser's work ends here: the data key was wrapped for every
	 * enclave at submit time, so the scheduler can dispatch to whichever one frees
	 * up without asking this tab for anything. The user can close it.
	 */
	const auditFleetJwts = () => {
		if (!accessToken) return;
		dispatch(
			sendJwtsToAuthBackend({
				accessToken,
				jwts: jwtList.map((e) => e.token),
			})
		)
			.unwrap()
			.catch((err) => {
				dispatch(setSnackbarMessage(String(err || "Failed to send JWTs to auth backend")));
				dispatch(setSnackbarSeverity("warning"));
				dispatch(setSnackbarOpen(true));
			});
	};

	const handleSubmitJob = async () => {
		const configBuffer = validateForSubmit();
		if (!configBuffer) return;

		dispatch(setValidationError(null));
		sessionStorage.removeItem(HISTORY_OUTPUT_MODE_KEY);
		dispatch(clearOutput());

		if (isDirectUpload) {
			const file = localFileRef.file;
			if (!file) {
				dispatch(
					setDirectUploadError(
						"The selected file is no longer available. Go back to the Data step and choose it again."
					)
				);
				return;
			}
			// Advance only once the job is actually queued; runDirectUpload reports
			// its own failures and leaves the user here to retry.
			const queued = await runDirectUpload(file);
			if (queued) {
				auditFleetJwts();
				dispatch(incrementByAmount(isDPFlow ? 10 : 9));
			}
			return;
		}

		try {
			dispatch(setSubmitting(true));
			const submitted = await submitJob({
				application: jobApplication,
				ingestMode: "blob",
				configBuffer,
				filename: datasetFileName || "dataset",
				urls: {
					blobUrl: effectiveBlobUrl.trim(),
					keyVaultUrl: effectiveKeyVaultUrl.trim(),
					outputContainerUrl: effectiveOutputContainerUrl.trim(),
				},
				middleware: fleet.middleware,
			});

			dispatch(setCurrentJob({ jobId: submitted.job.job_id, state: submitted.job.state }));

			await idbSafe(
				() =>
					idbPut(STORE_OUTPUT_KEYS, {
						runId: submitted.job.job_id,
						key: submitted.material.outputKey,
						createdAt: Date.now(),
					}),
				undefined
			);
			// Pointer to the record above, matching what the direct-upload path
			// does. Without it a blob-mode run reported its decryption key as
			// missing while the key sat in IndexedDB the whole time — the reader
			// had no id to look it up by.
			sessionStorage.setItem(DIRECT_RUN_ID_KEY, submitted.job.job_id);

			auditFleetJwts();
			dispatch(incrementByAmount(isDPFlow ? 10 : 9));
		} catch (e) {
			const message = e instanceof Error ? e.message : "Could not submit the job";
			dispatch(setSubmitError(message));
			dispatch(setSnackbarMessage(message));
			dispatch(setSnackbarSeverity("error"));
			dispatch(setSnackbarOpen(true));
		}
	};

	const currentConfig: { fileName: string; fileSize: number } | null = isDicom
		? dicomConfig.arrayBuffer
			? { fileName: dicomConfig.fileName, fileSize: dicomConfig.fileSize }
			: null
		: isImage
		? { fileName: imageConfig.fileName, fileSize: imageConfig.fileSize }
		: fileSelectionState.useGeneratedConfig
		? {
			fileName: 'generated-config.json',
			fileSize: formValues ? new TextEncoder().encode(JSON.stringify(formValues)).byteLength : 0,
		}
		: configMetadata ? { fileName: configMetadata.fileName, fileSize: configMetadata.fileSize } : null;

	const configReady = isDicom
		? Boolean(dicomConfig.arrayBuffer)
		: isImage || Boolean(fileSelectionState.useGeneratedConfig ? formValues : configMetadata);

	// Mirrors validateForSubmit: only blob mode has user-supplied URLs to check.
	// Direct mode deliberately has no blob URL (effectiveBlobUrl is ""), so
	// requiring one here made allInputsReady permanently false and hid the submit
	// button — the only thing that can start the upload — for the entire direct
	// flow. Keep the two checks in step.
	const urlsReady =
		isDirectUpload ||
		Boolean(
			effectiveBlobUrl.trim() &&
			effectiveKeyVaultUrl.trim() &&
			effectiveOutputContainerUrl.trim() &&
			validateUrl(effectiveBlobUrl) &&
			validateUrl(effectiveKeyVaultUrl) &&
			validateUrl(effectiveOutputContainerUrl)
		);

	const allInputsReady = Boolean(configReady && urlsReady);

	/**
	 * Start the run the user already consented to on the attestation step.
	 *
	 * The consent flag is one-shot and cleared before the submit is called, and
	 * the ref guards against a second pass (StrictMode mounts every effect
	 * twice in development) — submitting twice would create two jobs and burn a
	 * second enclave run. Everything else here is the same gate the manual
	 * button carries, so a state that would have left that button disabled
	 * falls through to it instead of failing silently.
	 */
	const autoRunFiredRef = useRef(false);
	// The ref is the double-fire guard; this mirrors it into render so the
	// manual button never flashes up in the gap between consent being consumed
	// and the upload reporting a status.
	const [autoRunStarted, setAutoRunStarted] = useState(false);

	/**
	 * Whether to show progress instead of the full page.
	 *
	 * The consent flag alone is not enough. Everything the auto-run effect below
	 * requires can be missing — a resumable upload from an interrupted run, an
	 * attestation that has not landed, a config that is not ready — and in each
	 * of those cases the run does NOT start. Keying the progress screen off
	 * consent alone left the user watching a spinner with nothing behind it, and
	 * hid the very controls that fix it: the resume offer and the submit button
	 * both live on the full page.
	 *
	 * So: show progress once it has actually started, or while it is still
	 * settling, or when it is ready to fire — and hand the page back the moment
	 * it is blocked, cancelled or failed.
	 */
	const uploadInFlight =
		directUpload.status === "preparing" ||
		directUpload.status === "uploading" ||
		directUpload.status === "finalizing";
	const autoRunBlocked =
		!allInputsReady || !fleet.middleware || Boolean(resumeRecord);
	const autoRunSettling = fleetStatus === "loading" || !resumeScanDone;
	const autoRunFailed =
		Boolean(submitError) ||
		Boolean(directUpload.error) ||
		directUpload.status === "cancelled";

	const isAutoRunning =
		!autoRunFailed &&
		(autoRunStarted || (runConsented && (autoRunSettling || !autoRunBlocked)));
	useEffect(() => {
		if (
			!runConsented ||
			autoRunFiredRef.current ||
			!allInputsReady ||
			isSubmitting ||
			!fleet.middleware ||
			fleetStatus === "loading" ||
			// An interrupted upload is offered for resume instead; starting a
			// fresh job here would strand it.
			!resumeScanDone ||
			resumeRecord ||
			directUpload.status !== "idle"
		) {
			return;
		}
		autoRunFiredRef.current = true;
		setAutoRunStarted(true);
		dispatch(setRunConsented(false));
		void handleSubmitJob();
		// handleSubmitJob is recreated every render; the ref above is what makes
		// this fire once, so it is deliberately not a dependency.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		runConsented,
		allInputsReady,
		isSubmitting,
		fleet.middleware,
		fleetStatus,
		resumeScanDone,
		resumeRecord,
		directUpload.status,
		dispatch,
	]);

	/*
	 * Auto-run shows progress, not the configuration form.
	 *
	 * The user consented on the attestation step; this step then creates the
	 * job and starts streaming, and jumps to the output page as soon as it
	 * has. Rendering the full form in the meantime made the whole page flash
	 * past — a screen offering choices nobody was being asked to make.
	 */
	if (isAutoRunning) {
		return (
			<div className="formComponent local-file-selector__wrapper">
				<Container maxWidth="md" sx={{ py: 6 }}>
					<CardHeader
						title={isDirectUpload ? "Encrypting and uploading" : "Starting your run"}
						subheader="Your data is encrypted in this browser before it leaves it."
					/>
					{isDirectUpload ? (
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
					) : (
						<Box sx={{ display: "flex", alignItems: "center", gap: 2, py: 4 }}>
							<CircularProgress size={22} />
							<Typography variant="body2" color="text.secondary">
								Sealing the configuration to the attested secure environment…
							</Typography>
						</Box>
					)}
					{submitError && (
						<Alert severity="error" sx={{ mt: 2 }}>
							{submitError}
						</Alert>
					)}

					{/* A way back, but only while nothing is mid-flight: leaving
					    during the stream would orphan the worker and strand a
					    half-fed job. Cancel is the exit while it is running, and
					    DatasetUploadProgress already offers that. */}
					{!uploadInFlight && (
						<Box sx={{ mt: 3 }}>
							<CustomButton
								startIcon={<ArrowBackIcon />}
								onClick={() => dispatch(decrement())}
							>
								Previous
							</CustomButton>
						</Box>
					)}
				</Container>
			</div>
		);
	}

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
									Paths, OCR and model settings are fixed by the secure environment and are not
									configurable.
								</Alert>
							) : isDicom ? (
								<Alert
									severity={dicomConfig.error ? "error" : "info"}
									className="local-file-selector__config-alert"
								>
									{dicomConfig.error ?? (
										<>
											dicom-config.json is generated from the DICOM De-identification panel.
											Paths and the UID-crosswalk / recognised-text switches are fixed by the
											secure environment and are not configurable.
										</>
									)}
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
										already reached the secure environment. Re-select{" "}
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
									<Alert severity="info" sx={{ mb: 2 }}>
										Your dataset is encrypted here in the browser and streamed to the
										secure environment in {formatFileSize(direct_upload.chunkSize)} chunks. The
										encryption key is wrapped with each attested secure environment's public key, so
										nothing in between can read it.
										<Typography variant="body2" sx={{ mt: 1 }}>
											The upload starts when you submit below. It cannot start earlier:
											every chunk is cryptographically bound to the job id, and the job
											does not exist until the configuration is submitted with it.
										</Typography>
									</Alert>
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
											• Input: streamed directly to the secure environment
											{directUpload.jobId ? ` (job ${directUpload.jobId})` : " — queued on submit"}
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

						{/*
						 * Hidden once an upload is in flight. `isSubmitting` goes false
						 * again as soon as the job is created — the chunk streaming that
						 * follows is not "submitting" — so without this the button came
						 * back mid-upload and a second click would create a second job.
						 */}
						{allInputsReady && directUpload.status === "idle" && !isAutoRunning && (
							<Box className="local-file-selector__encrypt-section">
								{fleet.middleware ? (
									<Alert severity="info" className="local-file-selector__attestation-warning">
										Your data key is sealed to the attested middleware.
										<strong> Once the upload finishes you can close this tab</strong> — the
										job runs when a secure environment frees up, and the result will be waiting in
										your run history.
									</Alert>
								) : (
									<Alert severity="warning" className="local-file-selector__attestation-warning">
										The middleware's attestation is no longer valid. Go back and verify it
										again — nothing is encrypted to an identity that has not been checked.
									</Alert>
								)}
								<Button
									variant="contained"
									size="large"
									fullWidth
									startIcon={
										isSubmitting ? <CircularProgress size={20} /> : <CloudUploadIcon />
									}
									onClick={handleSubmitJob}
									disabled={isSubmitting || fleetStatus === "loading" || !fleet.middleware}
									className="local-file-selector__encrypt-button"
								>
									{isSubmitting
										? "Submitting…"
										: isDirectUpload
										? "Encrypt & Upload to Secure Environment"
										: "Encrypt & Submit Job"}
								</Button>
								<Button
									variant="text"
									size="small"
									startIcon={<DownloadIcon />}
									onClick={handleDownloadConfigJson}
									disabled={!formValues}
									sx={{ mt: 1 }}
								>
									Download config
								</Button>
							</Box>
						)}

					</Box>
				</Paper>

				{submitError && (
					<Alert severity="error" className="local-file-selector__validation-alert">
						{submitError}
					</Alert>
				)}

				<Box className="local-file-selector__navigation">
					<CustomButton
						onClick={() => dispatch(decrement())}
						startIcon={<ArrowBackIcon />}
					>
						Previous
					</CustomButton>
					<Box className="local-file-selector__navigation-right" />
				</Box>
			</Container>
		</div>
	);
};

export default LocalFileSelector;

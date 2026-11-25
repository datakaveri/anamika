import { useEffect, useRef, useState } from "react";
import {
	Alert,
	Box,
	Button,
	CircularProgress,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	IconButton,
	Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import ClearIcon from "@mui/icons-material/Clear";
import { useDispatch, useSelector } from "react-redux";
import {
	getAssistantError,
	getAssistantLoading,
	getAssistantPhase,
	getPhase1Result,
	getPhase2Result,
	getSessionId,
	resetAssistant,
	runScan,
	runSuggest,
	getSessionSnapshot,
	requestChatOpen,
} from "@/store/privacyAssistant/privacyAssistantSlice";
import Papa from "papaparse";
import { localFileRef } from "@/store/localDataset/localFileRef";
import {
	getLocalDatasetFormat,
	getLocalDatasetMetadata,
	getLocalDatasetName,
	getLocalDatasetPreviewRows,
	setLocalDatasetMetadata,
} from "@/store/localDataset/localDatasetSlice";
import { buildTagsCsvFile, sendableTags } from "@/utils/dicomTagsForAssistant";
import { getInputBlobUrl } from "@/store/blobUrls/blobUrlsSlice";
import { selectAccessToken } from "@/store/auth/authSlice";
import type { RootState } from "@/store/store";
import {
	datasetKeyFor,
	deleteSessionFor,
	pruneSessions,
	saveSessionFor,
	userKeyFor,
} from "@/store/privacyAssistant/sessionStore";
import { Phase2Result } from "@/types/privacyAssistantTypes";
import Phase2View from "./Phase2View";
import "./PrivacyAssistant.scss";

const LOADING_MESSAGES: Record<string, string> = {
	scanning: "Analysing your dataset for privacy-sensitive columns…",
	phase1_review: "Analysing your dataset for privacy-sensitive columns…",
	suggesting: "Generating privacy technique suggestions…",
};

interface PrivacyAssistantModalProps {
	open: boolean;
	onClose: () => void;
	onApply: (phase2: Phase2Result) => void;
}

const PrivacyAssistantModal = ({ open, onClose, onApply }: PrivacyAssistantModalProps) => {
	const dispatch = useDispatch();
	const assistantPhase = useSelector(getAssistantPhase);
	const loading = useSelector(getAssistantLoading);
	const error = useSelector(getAssistantError);
	const phase2Result = useSelector(getPhase2Result);

	// Only what this component actually renders or acts on. The resumable state is
	// snapshotted by the slice (getSessionSnapshot) rather than reassembled here,
	// which is why there is no longer a selector per saved field.
	const sessionId = useSelector(getSessionId);
	const phase1Result = useSelector(getPhase1Result);
	const localDatasetMetadata = useSelector(getLocalDatasetMetadata);

	// DICOM has no file to upload here and no sample list to choose from: the tags
	// were parsed when the file was picked and are already in the store. The
	// source-picker step therefore has nothing to ask, so it is replaced with a
	// preview of exactly what will be sent.
	const datasetFormat = useSelector(getLocalDatasetFormat);
	const datasetName = useSelector(getLocalDatasetName);
	const previewRows = useSelector(getLocalDatasetPreviewRows) as Record<string, unknown>[];
	const isDicom = datasetFormat === "dicom";
	const tagRow = (previewRows?.[0] ?? {}) as Record<string, unknown>;
	const dicomTags = isDicom ? sendableTags(tagRow) : [];

	/**
	 * Which saved scan, if any, belongs to the person and the data in front of us.
	 *
	 * Both halves matter. Keyed on the dataset alone, scanning a second file
	 * offers the first one's results; keyed on neither — which is what the single
	 * localStorage key amounted to — a shared browser offers one user's column
	 * analysis to the next.
	 */
	const accessToken = useSelector(selectAccessToken);
	const inputBlobUrl = useSelector(getInputBlobUrl);
	const userKey = userKeyFor(accessToken);
	const datasetKey = datasetKeyFor({
		blobUrl: inputBlobUrl,
		file: localFileRef.file,
		fileName: localDatasetMetadata?.fileName,
	});
	const datasetLabel =
		localDatasetMetadata?.fileName || localFileRef.file?.name || inputBlobUrl || "dataset";

	// Snapshotting is the slice's job, so a new field in its state is saved
	// without this component being edited.
	const sessionSnapshot = useSelector((s: RootState) =>
		getSessionSnapshot(localDatasetMetadata ?? null)(s),
	);

	const [localFile, setLocalFile] = useState<File | null>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);

	// On modal open: sync the dataset the wizard already holds. Saved scans are
	// no longer offered for resume — the assistant is opened to analyse what is
	// in front of it, and a "previous session found" prompt asked the user to
	// adjudicate a cache before they had seen a single result.
	useEffect(() => {
		if (!open) return;
		setLocalFile(localFileRef.file);
		void pruneSessions(userKey);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, userKey, datasetKey]);

	// Save under (user, dataset) whenever the resumable state changes. Fire and
	// forget: losing a save costs a resume offer, and blocking on IndexedDB —
	// which is unavailable in some privacy modes — would cost the scan.
	useEffect(() => {
		if (!sessionSnapshot) return;
		void saveSessionFor(userKey, datasetKey, datasetLabel, sessionSnapshot);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [sessionSnapshot, userKey, datasetKey]);

	const handleFileChange = (file: File | null) => {
		if (!file) return;
		setLocalFile(file);
		localFileRef.file = file;
	};

	// Populate localDataset preview rows for scans started inside this modal, so
	// masking sample values / technique previews work and get persisted with the
	// session. Best-effort — scan proceeds regardless.
	const capturePreviewRows = (csvText: string, fileName: string) => {
		Papa.parse(csvText, {
			header: true,
			skipEmptyLines: true,
			preview: 10,
			complete: (results) => {
				const rows = (results.data as Record<string, unknown>[]) ?? [];
				if (!rows.length) return;
				dispatch(
					setLocalDatasetMetadata({
						fileName,
						datasetName: fileName.replace(/\.csv$/i, ""),
						rowCount: rows.length,
						columnCount: Object.keys(rows[0] ?? {}).length,
						previewRows: rows,
					}),
				);
			},
		});
	};

	const handleAnalyse = () => {
		if (isDicom) {
			// Tags and their values, as a one-row CSV — see utils/dicomTagsForAssistant.
			// The preview rows are already populated (the Data step parsed them), so
			// there is no capturePreviewRows call to make here.
			dispatch(runScan({ file: buildTagsCsvFile(tagRow, datasetName || "dicom") }) as any);
			return;
		}
		if (localFile) {
			// JSON/Excel are converted to CSV inside scanCsvApi (see utils/scanSample)
			// before /privacy/scan ever sees them — it only understands CSV.
			// A folder is scanned by its sample file alone. Read that sample the way
			// the Data step previewed it — for a one-patient JSON file, the patient
			// is the record, not the `visits` list inside it.
			const isFolder = Boolean(localDatasetMetadata?.folder);
			dispatch(
				runScan({ file: localFile, format: datasetFormat, jsonObjectIsRecord: isFolder }) as any
			);
			// Not for a folder: capturePreviewRows replaces the dataset metadata with
			// the sample file's, which drops the folder — and the upload would then
			// send the sample instead of the folder.
			if (!isFolder && (!datasetFormat || datasetFormat === "csv")) {
				localFile
					.text()
					.then((text) => capturePreviewRows(text, localFile.name))
					.catch(() => {});
			}
		}
	};

	// Auto-proceed: skip Phase 1 review, go straight to suggest
	useEffect(() => {
		if (assistantPhase === "phase1_review" && loading !== "failed" && sessionId && phase1Result) {
			const allIdentifiers = phase1Result.individual_candidates.map((c) => c.column);
			dispatch(runSuggest({ sessionId, confirmedIdentifiers: allIdentifiers }) as any);
		}
	}, [assistantPhase, loading]);

	const handleRetrySuggest = () => {
		if (sessionId && phase1Result) {
			const allIdentifiers = phase1Result.individual_candidates.map((c) => c.column);
			dispatch(runSuggest({ sessionId, confirmedIdentifiers: allIdentifiers }) as any);
		}
	};

	const handleClose = () => {
		onClose();
	};

	const handleApply = () => {
		if (phase2Result) {
			onApply(phase2Result);
			handleClose();
		}
	};

	// phase1_review is a transient state (auto-suggest fires immediately) — show spinner
	const isLoading = loading === "pending" || (assistantPhase === "phase1_review" && loading !== "failed");
	const isIdle = assistantPhase === "idle" && !isLoading;
	const canAnalyse = isDicom ? dicomTags.length > 0 : Boolean(localFile);

	/**
	 * Opening the assistant IS the request to analyse — there is nothing to ask
	 * for first, since the dataset was chosen two steps ago. The ref keeps a
	 * re-render (or StrictMode's second effect pass) from firing a second scan,
	 * and resets on close so re-opening can scan again.
	 */
	const autoScanFiredRef = useRef(false);
	useEffect(() => {
		if (!open) {
			autoScanFiredRef.current = false;
			return;
		}
		if (autoScanFiredRef.current || !isIdle || !canAnalyse || loading === "failed") return;
		autoScanFiredRef.current = true;
		handleAnalyse();
		// handleAnalyse closes over this render's file/tags; the ref is what makes
		// it fire once, so it is deliberately not a dependency.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, isIdle, canAnalyse, loading]);

	// Re-arms the auto-scan: resetting to idle is what lets the effect above run
	// again, so "New scan" starts one rather than dropping the user on an empty
	// screen with no way to trigger it.
	const handleNewScan = () => {
		dispatch(resetAssistant());
		autoScanFiredRef.current = false;
		// resetAssistant cannot do this — the reducer knows neither the user nor
		// the dataset the record is filed under.
		void deleteSessionFor(userKey, datasetKey);
	};

	return (
		<>
			<Dialog
				open={open}
				onClose={handleClose}
				maxWidth="lg"
				fullWidth
				PaperProps={{ sx: { minHeight: "70vh", maxHeight: "90vh" } }}
			>
				<DialogTitle sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", pb: 1 }}>
					<Box>
						<Typography variant="h6" fontWeight={700}>
							Privacy Configuration Assistant
						</Typography>
						<Typography variant="body2" color="text.secondary">
							{isDicom
								? "AI-powered DICOM tag analysis and technique suggestions"
								: "AI-powered column analysis and technique suggestions"}
						</Typography>
					</Box>
					<Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
						{assistantPhase !== "idle" && (
							<Button size="small" variant="outlined" color="error" onClick={handleNewScan}>
								New scan
							</Button>
						)}
						<IconButton size="small" onClick={handleClose}>
							<CloseIcon />
						</IconButton>
					</Box>
				</DialogTitle>

				<DialogContent dividers sx={{ overflowY: "auto" }}>
					{error && (
						<Alert
							severity="error"
							sx={{ mb: 2 }}
							action={
								isIdle && canAnalyse ? (
									<Button color="inherit" size="small" onClick={handleAnalyse}>
										Retry
									</Button>
								) : (assistantPhase === "phase1_review" && loading === "failed") ? (
									<Button color="inherit" size="small" onClick={handleRetrySuggest}>
										Retry
									</Button>
								) : undefined
							}
						>
							{/*
							 * `error` is already a sentence written for the user (see
							 * utils/apiError) — "Privacy Assistant is not available
							 * currently…" when the VM is down — so it is shown as-is
							 * rather than wrapped around a guess at the cause.
							 */}
							{error}
						</Alert>
					)}

					{isLoading && (
						<Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", py: 8 }}>
							<CircularProgress size={40} />
							<Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
								{isDicom && (assistantPhase === "scanning" || assistantPhase === "phase1_review")
									? "Analysing this file's DICOM tags for identifying information…"
									: LOADING_MESSAGES[assistantPhase] ?? "Processing…"}
							</Typography>
						</Box>
					)}

					{isIdle && (
						<Box>
							{isDicom ? (
								<Box>
									<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
										{dicomTags.length} tag{dicomTags.length === 1 ? "" : "s"} from{" "}
										{datasetName || "this file"} will be analysed
									</Typography>
									<Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
										The assistant reads each tag's name and its value, and suggests a technique
										for each one — the same analysis it runs on a CSV's columns. The pixel data
										is not sent.
									</Typography>

									{dicomTags.length === 0 ? (
										<Alert severity="warning">
											No readable tags were found in this file, so there is nothing to analyse.
											Assign techniques with Manual Config or a profile instead.
										</Alert>
									) : (
										<Box
											sx={{
												maxHeight: 280,
												overflow: "auto",
												border: "1px solid",
												borderColor: "divider",
												borderRadius: 1,
											}}
										>
											{dicomTags.map((tag, i) => (
												<Box
													key={tag}
													sx={{
														display: "flex",
														gap: 2,
														px: 1.5,
														py: 0.75,
														borderTop: i === 0 ? "none" : "1px solid",
														borderColor: "divider",
													}}
												>
													<Typography
														variant="caption"
														fontWeight={600}
														sx={{ minWidth: 200, flexShrink: 0, fontFamily: "monospace" }}
													>
														{tag}
													</Typography>
													<Typography
														variant="caption"
														color="text.secondary"
														sx={{ wordBreak: "break-word" }}
													>
														{String(tagRow[tag] ?? "")}
													</Typography>
												</Box>
											))}
										</Box>
									)}
								</Box>
							) : (
								!localFile && (
									/*
									 * Only reachable when the wizard has no dataset to hand —
									 * normally the scan has already started by the time this
									 * renders. Kept as the way out of that dead end rather than
									 * as a choice being offered.
									 */
									<Alert severity="info" sx={{ mb: 2 }}>
										No dataset was carried into the assistant. Pick a CSV to analyse.
									</Alert>
								)
							)}

							{!isDicom && (
							<Box
								className={`pa-upload-zone${localFile ? " pa-upload-zone--has-file" : ""}`}
								onClick={() => !localFile && fileInputRef.current?.click()}
								onDragOver={(e) => e.preventDefault()}
								onDrop={(e) => {
									e.preventDefault();
									const file = e.dataTransfer.files?.[0];
									if (file?.name.endsWith(".csv")) handleFileChange(file);
								}}
							>
								{localFile ? (
									<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
										<InsertDriveFileIcon color="primary" />
										<Typography variant="body2" fontWeight={500}>
											{localFile.name}
										</Typography>
										<IconButton
											size="small"
											onClick={(e) => {
												e.stopPropagation();
												setLocalFile(null);
												localFileRef.file = null;
											}}
										>
											<ClearIcon fontSize="small" />
										</IconButton>
									</Box>
								) : (
									<>
										<UploadFileIcon sx={{ fontSize: 36, color: "#4f46e5", mb: 1 }} />
										<Typography variant="body2" fontWeight={500}>
											Upload a CSV file
										</Typography>
										<Typography variant="caption" color="text.secondary">
											Drag & drop or click to browse
										</Typography>
									</>
								)}
							</Box>
							)}

							{!isDicom && (
							<input
								ref={fileInputRef}
								type="file"
								accept=".csv"
								style={{ display: "none" }}
								onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
							/>
							)}
						</Box>
					)}

					{!isLoading && assistantPhase === "phase2_review" && (
						<Phase2View onOpenChat={() => dispatch(requestChatOpen())} />
					)}
				</DialogContent>

				{/*
				 * No Analyse button: the scan starts on open. This only carries the
				 * way out for the no-dataset case above.
				 */}
				{isIdle && (
					<DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
						<Button onClick={handleClose} variant="outlined">
							Cancel
						</Button>
					</DialogActions>
				)}

				{assistantPhase === "phase2_review" && (
					<DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
						<Button onClick={handleClose} variant="outlined">
							Close
						</Button>
						<Button onClick={handleApply} variant="contained" disabled={!phase2Result}>
							Apply to Form
						</Button>
					</DialogActions>
				)}
			</Dialog>

			{/* ChatPanel is rendered globally in Router.tsx — no duplicate here */}
		</>
	);
};

export default PrivacyAssistantModal;

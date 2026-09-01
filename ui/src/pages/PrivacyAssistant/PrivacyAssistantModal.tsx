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
	Divider,
	IconButton,
	Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import ClearIcon from "@mui/icons-material/Clear";
import HistoryIcon from "@mui/icons-material/History";
import { useDispatch, useSelector } from "react-redux";
import {
	getAssistantError,
	getAssistantLoading,
	getAssistantPhase,
	getConfirmedIdentifiers,
	getChatFollowups,
	getChatHistory,
	getBlobUrl,
	getFilename,
	getHierarchies,
	getOverrides,
	getPhase1Result,
	getPhase2Result,
	getSessionId,
	resetAssistant,
	restoreSession,
	runScan,
	runScanFromUrl,
	runSuggest,
	loadPersistedSession,
	persistSession,
	SavedSession,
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
import { Phase2Result, SampleDataset } from "@/types/privacyAssistantTypes";
import Phase2View from "./Phase2View";
import SampleDatasetPicker from "./SampleDatasetPicker";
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

	// Selectors for session persistence
	const sessionId = useSelector(getSessionId);
	const filename = useSelector(getFilename);
	const blobUrl  = useSelector(getBlobUrl);
	const phase1Result = useSelector(getPhase1Result);
	const confirmedIdentifiers = useSelector(getConfirmedIdentifiers);
	const overrides = useSelector(getOverrides);
	const chatHistory = useSelector(getChatHistory);
	const chatFollowups = useSelector(getChatFollowups);

	const hierarchies = useSelector(getHierarchies);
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

	const [selectedSample, setSelectedSample] = useState<SampleDataset | null>(null);
	const [localFile, setLocalFile] = useState<File | null>(null);
	const [savedSession, setSavedSession] = useState<SavedSession | null>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);

	// On modal open: sync local file, check for saved session (but don't reset current session)
	useEffect(() => {
		if (open) {
			setLocalFile(localFileRef.file);
			if (assistantPhase === "idle") {
				const saved = loadPersistedSession();
				setSavedSession(saved);
			}
		}
	}, [open]);

	// Persist session to localStorage whenever key state changes
	useEffect(() => {
		if (assistantPhase !== "idle") {
			persistSession(
				{
					assistantPhase,
					sessionId,
					filename,
					blobUrl,
					phase1Result,
					phase2Result,
					confirmedIdentifiers,
					overrides,
					liveOverrides: [],
					chatHistory,
					chatFollowups,
					hierarchies,
					hierarchyRefining: [],
					allHierarchiesLoading: false,
					pendingUpdates: null,
					loading: loading as any,
					chatLoading: false,
					error: undefined,
					autoOpenModal: false,
				},
				localDatasetMetadata,
			);
		}
	}, [assistantPhase, chatHistory, overrides, confirmedIdentifiers, phase2Result, localDatasetMetadata]);

	const handleSelectSample = (sample: SampleDataset) => {
		setSelectedSample(sample);
		setLocalFile(null);
	};

	const handleClearSample = () => {
		setSelectedSample(null);
		setLocalFile(localFileRef.file);
	};

	const handleFileChange = (file: File | null) => {
		if (!file) return;
		setLocalFile(file);
		setSelectedSample(null);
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
		setSavedSession(null);
		if (isDicom) {
			// Tags and their values, as a one-row CSV — see utils/dicomTagsForAssistant.
			// The preview rows are already populated (the Data step parsed them), so
			// there is no capturePreviewRows call to make here.
			dispatch(runScan(buildTagsCsvFile(tagRow, datasetName || "dicom")) as any);
			return;
		}
		if (selectedSample) {
			dispatch(runScanFromUrl({ url: selectedSample.url, name: selectedSample.name }) as any);
			// Sample blobs are encrypted — use the bundled preview CSV instead
			fetch(`/samples/${selectedSample.id}.csv`, { cache: "no-store" })
				.then((r) => (r.ok ? r.text() : Promise.reject()))
				.then((text) => capturePreviewRows(text, `${selectedSample.id}.csv`))
				.catch(() => {});
		} else if (localFile) {
			dispatch(runScan(localFile) as any);
			localFile
				.text()
				.then((text) => capturePreviewRows(text, localFile.name))
				.catch(() => {});
		}
	};

	const handleResumeSession = () => {
		if (savedSession) {
			dispatch(restoreSession(savedSession));
			// Restore the dataset preview rows too — masking sample values and the
			// technique previews depend on them
			if (savedSession.localDataset?.previewRows?.length) {
				dispatch(setLocalDatasetMetadata(savedSession.localDataset));
			}
			setSavedSession(null);
		}
	};

	const handleNewScan = () => {
		dispatch(resetAssistant());
		setSavedSession(null);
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
	const canAnalyse = isDicom ? dicomTags.length > 0 : Boolean(selectedSample || localFile);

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
							{assistantPhase === "idle"
								? `${
										isDicom ? "Tag analysis failed" : "Scan failed"
								  } — the privacy analysis service may be unavailable. (${error})`
								: `Suggestions failed — the middleware may be unavailable. (${error})`}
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
							{/* Resume saved session banner */}
							{savedSession && (
								<Alert
									severity="info"
									icon={<HistoryIcon />}
									sx={{ mb: 2 }}
									action={
										<Box sx={{ display: "flex", gap: 1 }}>
											<Button size="small" variant="contained" onClick={handleResumeSession}>
												Resume
											</Button>
											<Button size="small" onClick={handleNewScan}>
												New scan
											</Button>
										</Box>
									}
								>
									<Typography variant="body2" fontWeight={600}>
										Previous session found: {savedSession.filename ?? "Unknown dataset"}
									</Typography>
									<Typography variant="caption" color="text.secondary">
										Phase {savedSession.assistantPhase === "phase2_review" ? "2 (Techniques)" : "1 (Identifiers)"} · {savedSession.chatHistory.length} chat messages · {new Date(savedSession.savedAt).toLocaleString()}
									</Typography>
								</Alert>
							)}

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
								<SampleDatasetPicker
									selectedId={selectedSample?.id ?? null}
									onSelect={handleSelectSample}
									onClear={handleClearSample}
									disabled={Boolean(localFile)}
								/>
							)}

							{!isDicom && (
							<Divider sx={{ my: 2 }}>
								<Typography variant="caption" color="text.secondary">
									or
								</Typography>
							</Divider>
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
						<Phase2View onOpenChat={() => {}} />
					)}
				</DialogContent>

				{isIdle && (
					<DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
						<Button onClick={handleClose} variant="outlined">
							Cancel
						</Button>
						<Button
							onClick={handleAnalyse}
							variant="contained"
							disabled={!canAnalyse}
						>
							{isDicom ? "Analyse tags" : "Analyse"}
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

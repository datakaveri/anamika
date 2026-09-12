import { useCallback, useRef, useState } from "react";
import { Box, Button, CircularProgress, Typography, Alert } from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { useDispatch, useSelector } from "react-redux";
import {
	getAssistantError,
	getAssistantLoading,
	getAssistantPhase,
	getFilename,
	resetAssistant,
	runScan,
} from "@/store/privacyAssistant/privacyAssistantSlice";
import Phase1View from "./Phase1View";
import Phase2View from "./Phase2View";
import ChatPanel from "./ChatPanel";
import "./PrivacyAssistant.scss";

const LOADING_MESSAGES: Record<string, string> = {
	scanning: "Analysing your dataset for privacy-sensitive columns…",
	suggesting: "Generating privacy technique suggestions…",
};

const FileUploadZone = ({ onFile }: { onFile: (file: File) => void }) => {
	const [dragging, setDragging] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	const handleDrop = useCallback(
		(e: React.DragEvent) => {
			e.preventDefault();
			setDragging(false);
			const file = e.dataTransfer.files[0];
			if (file && file.name.endsWith(".csv")) onFile(file);
		},
		[onFile]
	);

	const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (file) onFile(file);
	};

	return (
		<Box
			className={`pa-upload-zone ${dragging ? "pa-upload-zone--active" : ""}`}
			onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
			onDragLeave={() => setDragging(false)}
			onDrop={handleDrop}
			onClick={() => inputRef.current?.click()}
		>
			<input
				ref={inputRef}
				type="file"
				accept=".csv"
				style={{ display: "none" }}
				onChange={handleChange}
			/>
			<UploadFileIcon sx={{ fontSize: 52, color: "primary.main", mb: 2 }} />
			<Typography variant="h6" fontWeight={600} gutterBottom>
				Drop your CSV here, or click to browse
			</Typography>
			<Typography variant="body2" color="text.secondary">
				The assistant will scan it and identify privacy-sensitive columns.
			</Typography>
		</Box>
	);
};

const PrivacyAssistant = () => {
	const dispatch = useDispatch();
	const assistantPhase = useSelector(getAssistantPhase);
	const loading = useSelector(getAssistantLoading);
	const filename = useSelector(getFilename);
	const error = useSelector(getAssistantError);
	const [chatOpen, setChatOpen] = useState(false);

	const handleFile = (file: File) => {
		dispatch(runScan({ file }) as any);
	};

	const handleReset = () => {
		dispatch(resetAssistant());
		setChatOpen(false);
	};

	const isLoading = loading === "pending";

	return (
		<Box className="pa-root">
			<Box className="pa-page-header">
				<Box>
					<Typography variant="h4" fontWeight={700} className="pa-title">
						Privacy Configuration Assistant
					</Typography>
					<Typography variant="body2" color="text.secondary">
						Upload a dataset, review privacy risks, and generate a configuration file.
					</Typography>
				</Box>
				{assistantPhase !== "idle" && (
					<Button variant="outlined" size="small" onClick={handleReset}>
						Start over
					</Button>
				)}
			</Box>

			{filename && assistantPhase !== "idle" && (
				<Typography variant="caption" color="text.secondary" sx={{ mb: 1, display: "block" }}>
					Dataset: <strong>{filename}</strong>
				</Typography>
			)}

			{error && (
				<Alert severity="error" sx={{ mb: 2 }} onClose={handleReset}>
					{error.includes("500") || error.includes("scan")
						? "Failed to analyse dataset. Please check the CSV format."
						: error.includes("suggest")
						? "Failed to generate suggestions. Try re-uploading."
						: error}
				</Alert>
			)}

			{isLoading && (
				<Box className="pa-loading">
					<CircularProgress size={40} />
					<Typography variant="body1" color="text.secondary" sx={{ mt: 2 }}>
						{LOADING_MESSAGES[assistantPhase] ?? "Processing…"}
					</Typography>
				</Box>
			)}

			{!isLoading && assistantPhase === "idle" && (
				<FileUploadZone onFile={handleFile} />
			)}

			{!isLoading && assistantPhase === "phase1_review" && (
				<Phase1View onOpenChat={() => setChatOpen(true)} />
			)}

			{!isLoading && assistantPhase === "phase2_review" && (
				<Phase2View onOpenChat={() => setChatOpen(true)} />
			)}

			<ChatPanel open={chatOpen} />
		</Box>
	);
};

export default PrivacyAssistant;

import { useState, useRef } from "react";
import {
	Box,
	Button,
	Typography,
	Paper,
	IconButton,
	Alert,
} from "@mui/material";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import DeleteIcon from "@mui/icons-material/Delete";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import "./FileSelector.scss";

interface FileSelectorProps {
	label: string;
	accept?: string;
	onFileLoad: (arrayBuffer: ArrayBuffer, fileName: string) => void;
	description?: string;
	required?: boolean;
}

const FileSelector = ({
	label,
	accept = "*",
	onFileLoad,
	description,
	required = false,
}: FileSelectorProps) => {
	const [selectedFile, setSelectedFile] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [isDragging, setIsDragging] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);

	const handleFileSelection = async (file: File) => {
		try {
			setError(null);

			// Read file as ArrayBuffer
			const arrayBuffer = await file.arrayBuffer();

			onFileLoad(arrayBuffer, file.name);

			setSelectedFile(file.name);
		} catch (err) {
			setError(`Failed to read file: ${err instanceof Error ? err.message : "Unknown error"}`);
			setSelectedFile(null);
		}
	};

	const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		if (file) {
			handleFileSelection(file);
		}
	};

	const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
		event.preventDefault();
		setIsDragging(true);
	};

	const handleDragLeave = () => {
		setIsDragging(false);
	};

	const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
		event.preventDefault();
		setIsDragging(false);

		const file = event.dataTransfer.files?.[0];
		if (file) {
			handleFileSelection(file);
		}
	};

	const handleClearFile = () => {
		setSelectedFile(null);
		setError(null);
		if (fileInputRef.current) {
			fileInputRef.current.value = "";
		}
	};

	const handleButtonClick = () => {
		fileInputRef.current?.click();
	};

	const dropZoneClasses = [
		"file-selector__drop-zone",
		isDragging && "file-selector__drop-zone--dragging",
		selectedFile && "file-selector__drop-zone--selected",
	].filter(Boolean).join(" ");

	return (
		<Box className="file-selector__container">
			<Typography variant="subtitle1" className="file-selector__label">
				{label}
				{required && (
					<Typography component="span" color="error" className="file-selector__required-mark">
						*
					</Typography>
				)}
			</Typography>

			{description && (
				<Typography variant="body2" color="text.secondary" className="file-selector__description">
					{description}
				</Typography>
			)}

			<Paper
				elevation={0}
				onDragOver={handleDragOver}
				onDragLeave={handleDragLeave}
				onDrop={handleDrop}
				className={dropZoneClasses}
			>
				<input
					ref={fileInputRef}
					type="file"
					accept={accept}
					onChange={handleFileChange}
					className="file-selector__file-input"
				/>

				{selectedFile ? (
					<Box className="file-selector__file-info">
						<CheckCircleIcon color="success" />
						<Typography variant="body1" className="file-selector__file-name">
							{selectedFile}
						</Typography>
						<IconButton
							size="small"
							onClick={(e) => {
								e.stopPropagation();
								handleClearFile();
							}}
							className="file-selector__delete-button"
						>
							<DeleteIcon />
						</IconButton>
					</Box>
				) : (
					<Box onClick={handleButtonClick} className="file-selector__upload-area">
						<CloudUploadIcon className="file-selector__upload-icon" />
						<Typography variant="body1" className="file-selector__upload-text">
							Drag and drop your file here, or click to browse
						</Typography>
						<Button
							variant="contained"
							component="span"
							startIcon={<CloudUploadIcon />}
							className="file-selector__select-button"
						>
							Select File
						</Button>
					</Box>
				)}
			</Paper>

			{error && (
				<Alert severity="error" className="file-selector__error-alert">
					{error}
				</Alert>
			)}
		</Box>
	);
};

export default FileSelector;

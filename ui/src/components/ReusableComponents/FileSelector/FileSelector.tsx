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

			// Call the callback with ArrayBuffer and filename
			onFileLoad(arrayBuffer, file.name);

			// Update UI state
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

	return (
		<Box sx={{ mb: 3 }}>
			<Typography variant="subtitle1" sx={{ mb: 1, fontWeight: 500 }}>
				{label}
				{required && (
					<Typography component="span" color="error" sx={{ ml: 0.5 }}>
						*
					</Typography>
				)}
			</Typography>

			{description && (
				<Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
					{description}
				</Typography>
			)}

			<Paper
				elevation={0}
				onDragOver={handleDragOver}
				onDragLeave={handleDragLeave}
				onDrop={handleDrop}
				sx={{
					p: 3,
					border: "2px dashed",
					borderColor: isDragging
						? "primary.main"
						: selectedFile
							? "success.main"
							: "grey.300",
					backgroundColor: isDragging
						? "action.hover"
						: selectedFile
							? "success.50"
							: "background.paper",
					textAlign: "center",
					cursor: "pointer",
					transition: "all 0.3s ease",
					"&:hover": {
						borderColor: selectedFile ? "success.main" : "primary.main",
						backgroundColor: selectedFile ? "success.50" : "action.hover",
					},
				}}
			>
				<input
					ref={fileInputRef}
					type="file"
					accept={accept}
					onChange={handleFileChange}
					style={{ display: "none" }}
				/>

				{selectedFile ? (
					<Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 2 }}>
						<CheckCircleIcon color="success" />
						<Typography variant="body1" sx={{ fontWeight: 500 }}>
							{selectedFile}
						</Typography>
						<IconButton
							size="small"
							onClick={(e) => {
								e.stopPropagation();
								handleClearFile();
							}}
							sx={{ ml: 1 }}
						>
							<DeleteIcon />
						</IconButton>
					</Box>
				) : (
					<Box onClick={handleButtonClick}>
						<CloudUploadIcon sx={{ fontSize: 48, color: "text.secondary", mb: 1 }} />
						<Typography variant="body1" sx={{ mb: 1 }}>
							Drag and drop your file here, or click to browse
						</Typography>
						<Button variant="contained" component="span" startIcon={<CloudUploadIcon />}>
							Select File
						</Button>
					</Box>
				)}
			</Paper>

			{error && (
				<Alert severity="error" sx={{ mt: 2 }}>
					{error}
				</Alert>
			)}
		</Box>
	);
};

export default FileSelector;


import { useState } from "react";
import { Button, Box, Typography, Alert } from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import Papa from "papaparse";

interface CSVParserProps {
	onFileLoad: (data: any[], fileName: string) => void;
	onError?: (error: string) => void;
}

const CSVParser = ({ onFileLoad, onError }: CSVParserProps) => {
	const [fileName, setFileName] = useState<string>("");
	const [error, setError] = useState<string>("");

	const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];

		if (!file) {
			return;
		}

		// Check if file is CSV
		if (!file.name.endsWith(".csv")) {
			const errorMsg = "Please upload a CSV file";
			setError(errorMsg);
			if (onError) onError(errorMsg);
			return;
		}

		setFileName(file.name);
		setError("");

		// Parse CSV file
		Papa.parse(file, {
			header: true,
			skipEmptyLines: true,
			complete: (results) => {
				if (results.errors.length > 0) {
					const errorMsg = `Error parsing CSV: ${results.errors[0].message}`;
					setError(errorMsg);
					if (onError) onError(errorMsg);
					return;
				}

				if (results.data.length === 0) {
					const errorMsg = "CSV file is empty";
					setError(errorMsg);
					if (onError) onError(errorMsg);
					return;
				}

				// Extract filename without extension
				const datasetName = file.name.replace(".csv", "");
				onFileLoad(results.data, datasetName);
			},
			error: (error) => {
				const errorMsg = `Error reading file: ${error.message}`;
				setError(errorMsg);
				if (onError) onError(errorMsg);
			},
		});
	};

	return (
		<Box
			sx={{
				display: "flex",
				flexDirection: "column",
				alignItems: "center",
				gap: 2,
				p: 3,
				border: "2px dashed #ccc",
				borderRadius: 2,
				backgroundColor: "#f9f9f9",
			}}
		>
			<UploadFileIcon sx={{ fontSize: 48, color: "#666" }} />
			<Typography variant="h6">Upload CSV File</Typography>
			<Button variant="contained" component="label">
				Choose File
				<input
					type="file"
					accept=".csv"
					hidden
					onChange={handleFileUpload}
				/>
			</Button>
			{fileName && (
				<Typography variant="body2" color="success.main">
					Selected: {fileName}
				</Typography>
			)}
			{error && (
				<Alert severity="error" sx={{ width: "100%" }}>
					{error}
				</Alert>
			)}
		</Box>
	);
};

export default CSVParser;


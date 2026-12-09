import { useState } from "react";
import { Button, Box, Typography, Alert } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import Papa from "papaparse";

interface CSVParserProps {
	onFileLoad: (data: any[], fileName: string, file: File) => void;
	onError?: (error: string) => void;
}

const CSVParser = ({ onFileLoad, onError }: CSVParserProps) => {
	const [fileName, setFileName] = useState<string>("");
	const [error, setError] = useState<string>("");
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";

	const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];

		if (!file) {
			return;
		}

		if (!file.name.endsWith(".csv")) {
			const errorMsg = "Please upload a CSV file";
			setError(errorMsg);
			if (onError) onError(errorMsg);
			return;
		}

		setFileName(file.name);
		setError("");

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

				const datasetName = file.name.replace(".csv", "");
				onFileLoad(results.data, datasetName, file);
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
				border: isDark ? "2px dashed rgba(45,212,167,0.4)" : "2px dashed #ccc",
				borderRadius: 2,
				backgroundColor: isDark ? "rgba(18,25,38,0.7)" : "#f9f9f9",
				transition: "border-color 0.2s, background-color 0.2s",
			}}
		>
			<UploadFileIcon sx={{ fontSize: 48, color: isDark ? "#2dd4a7" : "#666" }} />
			<Typography variant="h6" sx={{ color: isDark ? "#dde6f0" : "inherit" }}>
				Upload CSV File
			</Typography>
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

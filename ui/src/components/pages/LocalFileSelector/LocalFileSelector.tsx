import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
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
} from "@mui/material";
import FileSelector from "@/components/ReusableComponents/FileSelector/FileSelector";
import {
	setSSHKey,
	setSymmetricKey,
	setConfigFile,
	toggleConfigSource,
	getSSHKey,
	getSymmetricKey,
	getConfigMetadata,
	getUseGeneratedConfig,
	getFileSelectorError,
} from "@/store/localFileSelector/localFileSelectorSlice";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DownloadIcon from "@mui/icons-material/Download";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { getFormValues } from "@/store/pipeline/pipelineSlice";
import "../styles.scss";

const LocalFileSelector = () => {
	const dispatch = useDispatch();

	// Get state from Redux
	const sshKey = useSelector(getSSHKey);
	const symmetricKey = useSelector(getSymmetricKey);
	const configMetadata = useSelector(getConfigMetadata);
	const useGeneratedConfig = useSelector(getUseGeneratedConfig);
	const error = useSelector(getFileSelectorError);
	const formValues = useSelector(getFormValues); // Get generated config from pipeline

	const [validationError, setValidationError] = useState<string | null>(null);

	const handleSSHKeyLoad = (arrayBuffer: ArrayBuffer, fileName: string) => {
		dispatch(
			setSSHKey({
				fileName,
				fileSize: arrayBuffer.byteLength,
				arrayBuffer,
			})
		);
	};

	const handleSymmetricKeyLoad = (
		arrayBuffer: ArrayBuffer,
		fileName: string
	) => {
		dispatch(
			setSymmetricKey({
				fileName,
				fileSize: arrayBuffer.byteLength,
				arrayBuffer,
			})
		);
	};

	const handleConfigLoad = async (
		arrayBuffer: ArrayBuffer,
		fileName: string
	) => {
		try {
			// Convert ArrayBuffer to string to parse JSON
			const decoder = new TextDecoder();
			const jsonString = decoder.decode(arrayBuffer);
			const configData = JSON.parse(jsonString);

			dispatch(
				setConfigFile({
					metadata: {
						fileName,
						fileSize: arrayBuffer.byteLength,
						arrayBuffer,
					},
					configData,
				})
			);
		} catch (err) {
			setValidationError(
				`Failed to parse config file: ${err instanceof Error ? err.message : "Invalid JSON"}`
			);
		}
	};

	const handleDownloadConfig = () => {
		if (!formValues) {
			setValidationError("No config available to download");
			return;
		}

		try {
			// Create blob from config JSON
			const configJson = JSON.stringify(formValues, null, 2);
			const blob = new Blob([configJson], { type: "application/json" });

			// Create download link
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = `pipeline-config-${Date.now()}.json`;
			document.body.appendChild(link);
			link.click();

			// Cleanup
			document.body.removeChild(link);
			URL.revokeObjectURL(url);
		} catch (err) {
			setValidationError(
				`Failed to download config: ${err instanceof Error ? err.message : "Unknown error"}`
			);
		}
	};

	const handleConfigSourceToggle = (
		event: React.ChangeEvent<HTMLInputElement>
	) => {
		dispatch(toggleConfigSource(event.target.checked));
		setValidationError(null);
	};

	const handleNext = () => {
		// Validate required files
		if (!sshKey) {
			setValidationError("Please select an SSH key file");
			return;
		}
		if (!symmetricKey) {
			setValidationError("Please select a symmetric key file");
			return;
		}
		if (!useGeneratedConfig && !configMetadata) {
			setValidationError("Please upload a config file or use the generated config");
			return;
		}

		setValidationError(null);
		// Proceed to next step
		dispatch(incrementByAmount(1));
	};

	return (
		<div className="formComponent">
			<CardHeader title="Secure File Selection" />

			<Container maxWidth="md" sx={{ mt: 2 }}>
				<Typography variant="body1" sx={{ mb: 4 }}>
					Select the required files for secure data processing.
				</Typography>

				{/* SSH Key Selection */}
				<FileSelector
					label="SSH Key"
					description="Select your SSH private key file to connect with the cloud server"
					accept=".pem,.key,.ppk,*"
					onFileLoad={handleSSHKeyLoad}
					required
				/>

				{/* Symmetric Key Selection */}
				<FileSelector
					label="Symmetric Encryption Key"
					description="Select the symmetric key file used to encrypt the dataset"
					accept=".key,.bin,*"
					onFileLoad={handleSymmetricKeyLoad}
					required
				/>

				<Divider sx={{ my: 4 }} />

				{/* Config Selection/Generation */}
				<Box sx={{ mb: 3 }}>
					<Typography variant="h6" sx={{ mb: 2 }}>
						Pipeline Configuration
					</Typography>

					<Paper elevation={1} sx={{ p: 3, mb: 2, backgroundColor: "info.50" }}>
						<Box
							sx={{
								display: "flex",
								justifyContent: "space-between",
								alignItems: "center",
								mb: 2,
							}}
						>
							<Typography variant="subtitle1">
								Configuration Source
							</Typography>
							<FormControlLabel
								control={
									<Switch
										checked={useGeneratedConfig}
										onChange={handleConfigSourceToggle}
									/>
								}
								label={
									useGeneratedConfig
										? "Use Generated Config"
										: "Use Uploaded Config"
								}
							/>
						</Box>

						{useGeneratedConfig ? (
							<Box>
								<Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
									Using the configuration generated from your pipeline settings
									in the Summary step.
								</Typography>
								<Button
									variant="outlined"
									startIcon={<DownloadIcon />}
									onClick={handleDownloadConfig}
									fullWidth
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

					{/* Display config info */}
					{useGeneratedConfig && formValues && (
						<Alert severity="info" sx={{ mt: 2 }}>
							Generated config contains{" "}
							{Object.keys(formValues).length} top-level keys
						</Alert>
					)}
					{!useGeneratedConfig && configMetadata && (
						<Alert severity="success" sx={{ mt: 2 }}>
							Config file loaded: {configMetadata.fileName} (
							{(configMetadata.fileSize / 1024).toFixed(2)} KB)
						</Alert>
					)}
				</Box>

				{/* Validation Errors */}
				{(validationError || error) && (
					<Alert severity="error" sx={{ mb: 2 }}>
						{validationError || error}
					</Alert>
				)}

				{/* File Summary */}
				{(sshKey || symmetricKey) && (
					<Paper elevation={0} sx={{ p: 2, backgroundColor: "grey.50", mb: 3 }}>
						<Typography variant="subtitle2" sx={{ mb: 1 }}>
							Selected Files:
						</Typography>
						{sshKey && (
							<Typography variant="body2" color="text.secondary">
								• SSH Key: {sshKey.fileName} (
								{(sshKey.fileSize / 1024).toFixed(2)} KB)
							</Typography>
						)}
						{symmetricKey && (
							<Typography variant="body2" color="text.secondary">
								• Symmetric Key: {symmetricKey.fileName} (
								{(symmetricKey.fileSize / 1024).toFixed(2)} KB)
							</Typography>
						)}
					</Paper>
				)}

				{/* Navigation Buttons */}
				<div className="buttons">
					<CustomButton
						onClick={() => dispatch(decrement())}
						startIcon={<ArrowBackIcon />}
					>
						Previous
					</CustomButton>

					<CustomButton
						onClick={handleNext}
						endIcon={<ArrowForwardIcon />}
						color="#009e5f"
					>
						Next
					</CustomButton>
				</div>
			</Container>
		</div>
	);
};

export default LocalFileSelector;


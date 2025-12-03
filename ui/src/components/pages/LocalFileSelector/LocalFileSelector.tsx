import { useState, useEffect } from "react";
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
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DownloadIcon from "@mui/icons-material/Download";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { getFormValues } from "@/store/pipeline/pipelineSlice";
import "../styles.scss";
import LocalEncryption from "../LocalEncryption/LocalEncryption";
import type { FileMetadata } from "@/types/fileTypes";
import { formatFileSize, downloadFile, getErrorMessage } from "@/utils/fileUtils";
import "./LocalFileSelector.scss";

const LocalFileSelector = () => {
	const dispatch = useDispatch();
	const formValues = useSelector(getFormValues);

	// Store file data in component state
	const [sshKey, setSSHKey] = useState<FileMetadata | null>(null);
	const [symmetricKey, setSymmetricKey] = useState<FileMetadata | null>(null);
	const [configMetadata, setConfigMetadata] = useState<FileMetadata | null>(null);
	const [configData, setConfigData] = useState<any>(null);
	const [useGeneratedConfig, setUseGeneratedConfig] = useState<boolean>(true);
	const [validationError, setValidationError] = useState<string | null>(null);

	// Cleanup: Zero out buffers on unmount for security
	useEffect(() => {
		return () => {
			try {
				if (sshKey?.arrayBuffer) {
					new Uint8Array(sshKey.arrayBuffer).fill(0);
				}
				if (symmetricKey?.arrayBuffer) {
					new Uint8Array(symmetricKey.arrayBuffer).fill(0);
				}
				if (configMetadata?.arrayBuffer) {
					new Uint8Array(configMetadata.arrayBuffer).fill(0);
				}
			} catch (e) {
				console.warn('Buffer cleanup failed:', e);
			}
		};
	}, [sshKey, symmetricKey, configMetadata]);

	const handleSSHKeyLoad = (arrayBuffer: ArrayBuffer, fileName: string) => {
		setSSHKey({
			fileName,
			fileSize: arrayBuffer.byteLength,
			arrayBuffer,
		});
	};

	const handleSymmetricKeyLoad = (
		arrayBuffer: ArrayBuffer,
		fileName: string
	) => {
		setSymmetricKey({
			fileName,
			fileSize: arrayBuffer.byteLength,
			arrayBuffer,
		});
	};

	const handleConfigLoad = async (
		arrayBuffer: ArrayBuffer,
		fileName: string
	) => {
		try {
			const decoder = new TextDecoder();
			const jsonString = decoder.decode(arrayBuffer);
			const parsedConfigData = JSON.parse(jsonString);

			setConfigMetadata({
				fileName,
				fileSize: arrayBuffer.byteLength,
				arrayBuffer,
			});
			setConfigData(parsedConfigData);
		} catch (err) {
			setValidationError(`Failed to parse config file: ${getErrorMessage(err) || "Invalid JSON"}`);
		}
	};

	const handleDownloadConfig = () => {
		if (!formValues) {
			setValidationError("No config available to download");
			return;
		}

		try {
			const configJson = JSON.stringify(formValues, null, 2);
			downloadFile(configJson, `pipeline-config-${Date.now()}.json`);
		} catch (err) {
			setValidationError(`Failed to download config: ${getErrorMessage(err)}`);
		}
	};

	const handleConfigSourceToggle = (
		event: React.ChangeEvent<HTMLInputElement>
	) => {
		setUseGeneratedConfig(event.target.checked);
		setValidationError(null);
	};

	const handleNext = () => {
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
		dispatch(incrementByAmount(1));
	};

	return (
		<>
		<div className="formComponent">
			<CardHeader title="Secure File Selection" />

			<Container maxWidth="md" className="local-file-selector__container">
				<Typography variant="body1" className="local-file-selector__description">
					Select the required files for secure data processing.
				</Typography>

				<FileSelector
					label="SSH Key"
					description="Select your SSH private key file to connect with the cloud server"
					accept=".pem,.key,.ppk,*"
					onFileLoad={handleSSHKeyLoad}
					required
				/>

				<FileSelector
					label="Symmetric Encryption Key"
					description="Select the symmetric key file used to encrypt the dataset"
					accept=".key,.bin,*"
					onFileLoad={handleSymmetricKeyLoad}
					required
				/>

				<Divider className="local-file-selector__divider" />

				<Box className="local-file-selector__config-section">
					<Typography variant="h6" className="local-file-selector__config-title">
						Pipeline Configuration
					</Typography>

					<Paper elevation={1} className="local-file-selector__config-paper">
						<Box className="local-file-selector__config-header">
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
								<Typography variant="body2" color="text.secondary" className="local-file-selector__config-description">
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

					{!useGeneratedConfig && configMetadata && (
						<Alert severity="success" className="local-file-selector__config-alert">
							Config file loaded: {configMetadata.fileName} ({formatFileSize(configMetadata.fileSize)})
						</Alert>
					)}
				</Box>

				{validationError && (
					<Alert severity="error" className="local-file-selector__validation-alert">
						{validationError}
					</Alert>
				)}

				{(sshKey || symmetricKey) && (
					<Paper elevation={0} className="local-file-selector__selected-files-paper">
						<Typography variant="subtitle2" className="local-file-selector__selected-files-title">
							Selected Files:
						</Typography>
						{sshKey && (
							<Typography variant="body2" color="text.secondary">
								• SSH Key: {sshKey.fileName} ({formatFileSize(sshKey.fileSize)})
							</Typography>
						)}
						{symmetricKey && (
							<Typography variant="body2" color="text.secondary">
								• Symmetric Key: {symmetricKey.fileName} ({formatFileSize(symmetricKey.fileSize)})
							</Typography>
						)}
					</Paper>
				)}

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
		{sshKey && symmetricKey && (useGeneratedConfig ? formValues : configMetadata) && (
			<LocalEncryption 
				files={{
					sshKey,
					symmetricKey,
					config: useGeneratedConfig 
						? {
							fileName: 'generated-config.json',
							fileSize: new TextEncoder().encode(JSON.stringify(formValues)).byteLength,
							arrayBuffer: new TextEncoder().encode(JSON.stringify(formValues)).buffer
						}
						: configMetadata!,
					configData: useGeneratedConfig ? formValues : configData,
				}} 
			/>
		)}
		</>
	);
};

export default LocalFileSelector;


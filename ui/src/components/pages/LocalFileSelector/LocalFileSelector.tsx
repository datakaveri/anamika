import { useState, useEffect, useRef, useMemo } from "react";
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
	CircularProgress,
} from "@mui/material";
import FileSelector from "@/components/ReusableComponents/FileSelector/FileSelector";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DownloadIcon from "@mui/icons-material/Download";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import LockIcon from "@mui/icons-material/Lock";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { getFormValues } from "@/store/pipeline/pipelineSlice";
import { sendBundleToTee } from "@/store/sendBundleToTee/sendBundleToTeeSlice";
import { AppDispatch, RootState } from "@/store/store";
import { encryptFilesThunk } from "@/store/encryption/thunks/encryptFilesThunk";
import { setUseGeneratedConfig, setValidationError } from "@/store/fileSelection/fileSelectionSlice";
import { useTeePublicKey } from "@/hooks/useTeePublicKey";
import type { FileMetadata } from "@/types/fileTypes";
import { formatFileSize, downloadFile, getErrorMessage, validateFileBuffer } from "@/utils/fileUtils";
import SshConfigForm from "@/components/ReusableComponents/SshConfigForm/SshConfigForm";
import type { SshConfig } from "@/types/sshConfigTypes";
import { validateSshConfig, createSshConfigFile } from "@/types/sshConfigTypes";
import "../styles.scss";
import "./LocalFileSelector.scss";

const LocalFileSelector = () => {
	const dispatch = useDispatch<AppDispatch>();
	const formValues = useSelector(getFormValues);
	const attestationState = useSelector((state: RootState) => state.attestationStatus);
	const bundleError = useSelector((state: RootState) => state.sendBundleToTee.error);
	
	const encryptionState = useSelector((state: RootState) => state.encryption);
	const fileSelectionState = useSelector((state: RootState) => state.fileSelection);
	
	useTeePublicKey();

	const [sshKey, setSSHKey] = useState<FileMetadata | null>(null);
	const [symmetricKey, setSymmetricKey] = useState<FileMetadata | null>(null);
	const [configMetadata, setConfigMetadata] = useState<FileMetadata | null>(null);
	const [sshConfig, setSshConfig] = useState<Partial<SshConfig>>({
		ssh_host: '',
		ssh_user: '',
		remote_data_dir: '',
		remote_output_dir: '',
	});
	const [sshConfigErrors, setSshConfigErrors] = useState<string[]>([]);

	const sshKeyBufferRef = useRef<ArrayBuffer | null>(null);
	const symmetricKeyBufferRef = useRef<ArrayBuffer | null>(null);
	const configBufferRef = useRef<ArrayBuffer | null>(null);

	useEffect(() => {
		return () => {
			const buffers = [
				sshKeyBufferRef.current,
				symmetricKeyBufferRef.current,
				configBufferRef.current,
			];

			buffers.forEach((buffer) => {
				if (buffer) {
					try {
						new Uint8Array(buffer).fill(0);
					} catch {
					}
				}
			});
		};
	}, []);

	const createFileLoadHandler = (
		setFile: (file: FileMetadata) => void,
		bufferRef: React.MutableRefObject<ArrayBuffer | null>,
		fileType: string
	) => {
		return (arrayBuffer: ArrayBuffer, fileName: string) => {
			try {
				validateFileBuffer(arrayBuffer, fileName, fileType);
				bufferRef.current = arrayBuffer;
				setFile({
					fileName,
					fileSize: arrayBuffer.byteLength,
					arrayBuffer,
				});
				dispatch(setValidationError(null));
			} catch (err) {
				dispatch(setValidationError(getErrorMessage(err)));
			}
		};
	};

	const handleSSHKeyLoad = createFileLoadHandler(setSSHKey, sshKeyBufferRef, 'SSH key');
	const handleSymmetricKeyLoad = createFileLoadHandler(setSymmetricKey, symmetricKeyBufferRef, 'Symmetric key');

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

	const handleSshConfigChange = (field: keyof SshConfig, value: string) => {
		setSshConfig((prev) => ({ ...prev, [field]: value }));
		setSshConfigErrors([]);
		dispatch(setValidationError(null));
	};

	const sshConfigFile = useMemo((): FileMetadata | null => {
		const validation = validateSshConfig(sshConfig);
		if (!validation.isValid) {
			return null;
		}

		const { arrayBuffer } = createSshConfigFile(sshConfig as SshConfig);
		return {
			fileName: 'ssh-config.json',
			fileSize: arrayBuffer.byteLength,
			arrayBuffer,
		};
	}, [sshConfig]);

	useEffect(() => {
		const validation = validateSshConfig(sshConfig);
		setSshConfigErrors(validation.isValid ? [] : validation.errors);
	}, [sshConfig]);

	const handleEncrypt = async () => {
		if (!sshKey || !symmetricKey || !(fileSelectionState.useGeneratedConfig ? formValues : configMetadata)) {
			dispatch(setValidationError("Please select all required files before encrypting"));
			return;
		}

		if (!sshConfigFile) {
			dispatch(setValidationError("Please fill in all SSH configuration fields correctly"));
			return;
		}

		const configFile = fileSelectionState.useGeneratedConfig 
			? {
				fileName: 'generated-config.json',
				fileSize: new TextEncoder().encode(JSON.stringify(formValues)).byteLength,
				arrayBuffer: new TextEncoder().encode(JSON.stringify(formValues)).buffer
			}
			: configMetadata!;

		try {
			await dispatch(encryptFilesThunk({
				sshKey,
				symmetricKey,
				config: configFile,
				sshConfig: sshConfigFile,
				teePublicKey: encryptionState.teePublicKey,
			})).unwrap();
		} catch (err) {
		}
	};

	const handleDownloadBundle = () => {
		if (encryptionState.encryptedBundle) {
			const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
			downloadFile(encryptionState.encryptedBundle, `encrypted-bundle-${timestamp}.json`);
		}
	};

	const handleSendToTee = async () => {
		try {
			if (encryptionState.encryptedBundleObject) {
				await dispatch(sendBundleToTee(encryptionState.encryptedBundleObject)).unwrap();
			} else if (encryptionState.encryptedBundle) {
				const parsedBundle = JSON.parse(encryptionState.encryptedBundle);
				await dispatch(sendBundleToTee(parsedBundle)).unwrap();
			}
			dispatch(incrementByAmount(8));
		} catch (err) {
			// Error handling is done by the slice
		}
	};

	const allFilesReady = sshKey && symmetricKey && (fileSelectionState.useGeneratedConfig ? formValues : configMetadata) && sshConfigFile;
	const isAttestationVerified = attestationState.status === 'verified';
	const currentConfig = fileSelectionState.useGeneratedConfig 
		? {
			fileName: 'generated-config.json',
			fileSize: formValues ? new TextEncoder().encode(JSON.stringify(formValues)).byteLength : 0,
		}
		: configMetadata;

	return (
		<div className="formComponent local-file-selector__wrapper">
			<Container maxWidth="lg" className="local-file-selector__container">
				<Paper elevation={3} className="local-file-selector__section">
					<CardHeader title="Secure File Encryption" />
					<Box className="local-file-selector__content">
						<Typography variant="body1" className="local-file-selector__description">
							Select the required files for secure file encryption.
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

							{!fileSelectionState.useGeneratedConfig && configMetadata && (
								<Alert severity="success" className="local-file-selector__config-alert">
									Config file loaded: {configMetadata.fileName} ({formatFileSize(configMetadata.fileSize)})
								</Alert>
							)}
						</Box>

						<Divider className="local-file-selector__divider" />

						<SshConfigForm
							config={sshConfig}
							onChange={handleSshConfigChange}
						/>

						{fileSelectionState.validationError && (
							<Alert severity="error" className="local-file-selector__validation-alert">
								{fileSelectionState.validationError}
							</Alert>
						)}

						{encryptionState.keyExtractionError && (
							<Alert severity="error" className="local-file-selector__validation-alert">
								{encryptionState.keyExtractionError}
							</Alert>
						)}

						{encryptionState.encryptionError && (
							<Alert severity="error" className="local-file-selector__validation-alert">
								{encryptionState.encryptionError}
							</Alert>
						)}

						{(sshKey || symmetricKey || currentConfig || sshConfigFile) && (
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
								{currentConfig && (
									<Typography variant="body2" color="text.secondary">
										• Config: {currentConfig.fileName} ({formatFileSize(currentConfig.fileSize)})
									</Typography>
								)}
								{sshConfigFile && (
									<Typography variant="body2" color="text.secondary">
										• SSH Config: {sshConfigFile.fileName} ({formatFileSize(sshConfigFile.fileSize)})
									</Typography>
								)}
							</Paper>
						)}

						{allFilesReady && !encryptionState.encryptedBundle && (
							<Box className="local-file-selector__encrypt-section">
								{!isAttestationVerified && (
									<Alert severity="warning" className="local-file-selector__attestation-warning">
										MAA Attestation must be verified before encryption can proceed.
									</Alert>
								)}
								<Button
									variant="contained"
									size="large"
									fullWidth
									startIcon={encryptionState.isEncrypting ? <CircularProgress size={20} /> : <LockIcon />}
									onClick={handleEncrypt}
									disabled={encryptionState.isEncrypting || !encryptionState.teePublicKey.trim() || !isAttestationVerified}
									className="local-file-selector__encrypt-button"
								>
									{encryptionState.isEncrypting ? 'Encrypting...' : 'Encrypt Files'}
								</Button>
							</Box>
						)}

						{encryptionState.encryptedBundle && (
							<Alert severity="success" icon={<CheckCircleIcon />} className="local-file-selector__encryption-success">
								<Typography variant="body2" fontWeight="medium" gutterBottom>
									Encryption Successful!
								</Typography>
								<Typography variant="body2" color="text.secondary">
									Bundle size: {formatFileSize(encryptionState.bundleSize || 0)}
								</Typography>
							</Alert>
						)}

					</Box>
				</Paper>

				{bundleError && (
					<Alert severity="error" className="local-file-selector__validation-alert">
						{bundleError}
					</Alert>
				)}

				<Box className="local-file-selector__navigation">
					<CustomButton
						onClick={() => dispatch(decrement())}
						startIcon={<ArrowBackIcon />}
					>
						Previous
					</CustomButton>
					<Box className="local-file-selector__navigation-right">
						{encryptionState.encryptedBundle && (
							<>
								<Button
									variant="contained"
									size="large"
									startIcon={<DownloadIcon />}
									onClick={handleDownloadBundle}
									color="success"
									className="local-file-selector__download-button"
								>
									Download Bundle
								</Button>
								<Button
									variant="contained"
									size="large"
									startIcon={<CloudUploadIcon />}
									onClick={handleSendToTee}
									color="primary"
									className="local-file-selector__send-button"
								>
									Send to TEE
								</Button>
							</>
						)}
					</Box>
				</Box>
			</Container>
		</div>
	);
};

export default LocalFileSelector;


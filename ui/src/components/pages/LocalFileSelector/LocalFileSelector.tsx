import { useState, useEffect, useRef, useContext } from "react";
import { useDispatch, useSelector } from "react-redux";
import { FormValuesContext } from "@/components/pages";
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
	TextField,
	Autocomplete,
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
import { sendJwtsToAuthBackend } from "@/store/sendJwtsToAuthBackend/sendJwtsToAuthBackendSlice";
import { selectAccessToken } from "@/store/auth/authSlice";
import {
	setSnackbarMessage,
	setSnackbarOpen,
	setSnackbarSeverity,
} from "@/store/snackbar/snackbarSlice";
import { AppDispatch, RootState } from "@/store/store";
import { encryptFilesThunk } from "@/store/encryption/thunks/encryptFilesThunk";
import { setUseGeneratedConfig, setValidationError } from "@/store/fileSelection/fileSelectionSlice";
import { useTeePublicKey } from "@/hooks/useTeePublicKey";
import type { FileMetadata } from "@/types/fileTypes";
import { formatFileSize, downloadFile, getErrorMessage, validateUrl } from "@/utils/fileUtils";
import { clearOutput } from "@/store/output/outputSlice";
import "../styles.scss";
import "./LocalFileSelector.scss";

const BLOB_URL_OPTIONS = [
	"https://anondata.blob.core.windows.net/encrypted-data/synthetic_profiles.csv.enc",
	"https://anondata.blob.core.windows.net/encrypted-data/dp_test_dataset.csv.enc",
];

const KEY_VAULT_URL_OPTIONS = [
	"https://teekeyvault.vault.azure.net/secrets/SyntheticProfilesKey/92a081e2fda342c3a42213d3ad701945",
];

const OUTPUT_BLOB_URL_OPTIONS = [
	"https://anondata.blob.core.windows.net/output-data/",
];
const HISTORY_OUTPUT_MODE_KEY = "spider.historyOutputMode";

const LocalFileSelector = () => {
	const dispatch = useDispatch<AppDispatch>();
	const values = useContext(FormValuesContext);
	const formValues = useSelector(getFormValues);
	const isDPFlow = values?.operations?.includes("dp");
	const attestationState = useSelector((state: RootState) => state.attestationStatus);
	const bundleError = useSelector((state: RootState) => state.sendBundleToTee.error);
	const accessToken = useSelector(selectAccessToken);
	const jwtList = useSelector((state: RootState) => state.jwtManagement.jwtList);

	const encryptionState = useSelector((state: RootState) => state.encryption);
	const fileSelectionState = useSelector((state: RootState) => state.fileSelection);
	
	useTeePublicKey();

	const [configMetadata, setConfigMetadata] = useState<FileMetadata | null>(null);
	const [blobUrl, setBlobUrl] = useState<string>('https://anondata2.blob.core.windows.net/encrypted-data/synthetic_profiles.csv.enc');
	const [keyVaultUrl, setKeyVaultUrl] = useState<string>('https://anon-kv-p3dx.vault.azure.net/secrets/dataset-encryption-key/16452680acef4400baa1363dbb6d0bb6');
	const [outputContainerUrl, setOutputContainerUrl] = useState<string>('https://anondata2.blob.core.windows.net/output-data/');

	useEffect(() => {
		if (!outputContainerUrl?.trim()) return;
		sessionStorage.setItem("spider.outputContainerUrl", outputContainerUrl.trim());
	}, [outputContainerUrl]);

	const configBufferRef = useRef<ArrayBuffer | null>(null);

	useEffect(() => {
		return () => {
			if (configBufferRef.current) {
				try {
					new Uint8Array(configBufferRef.current).fill(0);
				} catch {
				}
			}
		};
	}, []);


	const handleUrlValueChange = (
		url: string,
		setUrl: (value: string) => void,
		errorMessage: string
	) => {
		setUrl(url);
		if (url && !validateUrl(url)) {
			dispatch(setValidationError(errorMessage));
		} else {
			dispatch(setValidationError(null));
		}
	};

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



	const handleEncrypt = async () => {
		if (!(fileSelectionState.useGeneratedConfig ? formValues : configMetadata)) {
			dispatch(setValidationError("Please provide configuration before encrypting"));
			return;
		}

		if (!blobUrl.trim()) {
			dispatch(setValidationError("Please provide blob URL"));
			return;
		}

		if (!keyVaultUrl.trim()) {
			dispatch(setValidationError("Please provide key vault URL"));
			return;
		}

		if (!outputContainerUrl.trim()) {
			dispatch(setValidationError("Please provide output container URL"));
			return;
		}

		if (!validateUrl(blobUrl)) {
			dispatch(setValidationError("Invalid blob URL format"));
			return;
		}
		if (!validateUrl(keyVaultUrl)) {
			dispatch(setValidationError("Invalid key vault URL format"));
			return;
		}
		if (!validateUrl(outputContainerUrl)) {
			dispatch(setValidationError("Invalid output container URL format"));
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
				config: configFile,
				blobUrl: blobUrl.trim(),
				keyVaultUrl: keyVaultUrl.trim(),
				outputContainerUrl: outputContainerUrl.trim(),
				teePublicKey: encryptionState.teePublicKey,
			})).unwrap();
		} catch (err) {
			// Error handling is done by Redux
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
			if (accessToken) {
				dispatch(
					sendJwtsToAuthBackend({
						accessToken,
						jwts: jwtList.map((e) => e.token),
					})
				).unwrap().catch((err) => {
					dispatch(setSnackbarMessage(String(err || "Failed to send JWTs to auth backend")));
					dispatch(setSnackbarSeverity("warning"));
					dispatch(setSnackbarOpen(true));
				});
			}
			sessionStorage.removeItem(HISTORY_OUTPUT_MODE_KEY);
			dispatch(clearOutput());
			dispatch(incrementByAmount(isDPFlow ? 9 : 8));
		} catch (err) {
			// Error handling is done by the slice
		}
	};

	const isAttestationVerified = attestationState.status === 'verified';
	const currentConfig: { fileName: string; fileSize: number } | null = fileSelectionState.useGeneratedConfig 
		? {
			fileName: 'generated-config.json',
			fileSize: formValues ? new TextEncoder().encode(JSON.stringify(formValues)).byteLength : 0,
		}
		: configMetadata ? { fileName: configMetadata.fileName, fileSize: configMetadata.fileSize } : null;

	const allInputsReady = Boolean(
		(fileSelectionState.useGeneratedConfig ? formValues : configMetadata) &&
		blobUrl.trim() &&
		keyVaultUrl.trim() &&
		outputContainerUrl.trim() &&
		validateUrl(blobUrl) &&
		validateUrl(keyVaultUrl) &&
		validateUrl(outputContainerUrl)
	);

	return (
		<div className="formComponent local-file-selector__wrapper">
			<Container maxWidth="lg" className="local-file-selector__container">
				<Paper elevation={3} className="local-file-selector__section">
					<CardHeader title="Secure File Encryption" />
					<Box className="local-file-selector__content">
						<Typography variant="body1" className="local-file-selector__description">
							Provide the required URLs and configuration for secure encryption.
						</Typography>

						<Box className="local-file-selector__url-section">
							<Autocomplete
								freeSolo
								options={BLOB_URL_OPTIONS}
								inputValue={blobUrl}
								onInputChange={(_, value) =>
									handleUrlValueChange(
										value,
										setBlobUrl,
										"Invalid blob URL format"
									)
								}
								renderInput={(params) => (
									<TextField
										{...params}
										fullWidth
										label="Blob URL"
										required
										margin="normal"
										variant="outlined"
										helperText="URL to the blob storage location"
										error={blobUrl !== '' && !validateUrl(blobUrl)}
									/>
								)}
							/>

							<Autocomplete
								freeSolo
								options={KEY_VAULT_URL_OPTIONS}
								inputValue={keyVaultUrl}
								onInputChange={(_, value) =>
									handleUrlValueChange(
										value,
										setKeyVaultUrl,
										"Invalid key vault URL format"
									)
								}
								renderInput={(params) => (
									<TextField
										{...params}
										fullWidth
										label="Key Vault URL"
										required
										margin="normal"
										variant="outlined"
										helperText="URL to the key vault service"
										error={keyVaultUrl !== '' && !validateUrl(keyVaultUrl)}
									/>
								)}
							/>

							<Autocomplete
								freeSolo
								options={OUTPUT_BLOB_URL_OPTIONS}
								inputValue={outputContainerUrl}
								onInputChange={(_, value) =>
									handleUrlValueChange(
										value,
										setOutputContainerUrl,
										"Invalid output container URL format"
									)
								}
								renderInput={(params) => (
									<TextField
										{...params}
										fullWidth
										label="Output Container URL"
										required
										margin="normal"
										variant="outlined"
										helperText="URL where TEE will send the encrypted output"
										error={outputContainerUrl !== '' && !validateUrl(outputContainerUrl)}
									/>
								)}
							/>
						</Box>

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
											className="local-file-selector__download-config-button"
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

						{(currentConfig || blobUrl || keyVaultUrl || outputContainerUrl) && (
							<Paper elevation={0} className="local-file-selector__selected-files-paper">
								<Typography variant="subtitle2" className="local-file-selector__selected-files-title">
									Configuration Summary:
								</Typography>
								{currentConfig && (
									<Typography variant="body2" color="text.secondary">
										• Config: {currentConfig.fileName} ({formatFileSize(currentConfig.fileSize)})
									</Typography>
								)}
								{blobUrl && (
									<Typography variant="body2" color="text.secondary">
										• Blob URL: {blobUrl}
									</Typography>
								)}
								{keyVaultUrl && (
									<Typography variant="body2" color="text.secondary">
										• Key Vault URL: {keyVaultUrl}
									</Typography>
								)}
								{outputContainerUrl && (
									<Typography variant="body2" color="text.secondary">
										• Output Container URL: {outputContainerUrl}
									</Typography>
								)}
							</Paper>
						)}

						{allInputsReady && !encryptionState.encryptedBundle && (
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

import { useDispatch, useSelector } from "react-redux";
import { AppDispatch } from "@/store/store";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import {
	getInputBlobUrl,
	getOutputContainerUrl,
	getKeyVaultUrl,
	setInputBlobUrl,
	setOutputContainerUrl,
	setKeyVaultUrl,
	getInputIsFolder,
} from "@/store/blobUrls/blobUrlsSlice";
import { blobFolderName, blobInputUrlProblem } from "@/utils/blobFolderUrl";
import {
	Box,
	Typography,
	TextField,
	Autocomplete,
	Alert,
	Button,
} from "@mui/material";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import { validateUrl } from "@/utils/fileUtils";
import { useEffect } from "react";
import { requestAutoOpen } from "@/store/privacyAssistant/privacyAssistantSlice";
import "../styles.scss";

const BLOB_URL_OPTIONS = [
	"https://anondata2.blob.core.windows.net/encrypted-data/synthetic_profiles.csv.enc",
	"https://anondata2.blob.core.windows.net/encrypted-data/healthcare_standard.csv.enc",
];

const KEY_VAULT_URL_OPTIONS = [
	"https://anon-kv-p3dx.vault.azure.net/secrets/dataset-encryption-key/16452680acef4400baa1363dbb6d0bb6",
];

const OUTPUT_BLOB_URL_OPTIONS = [
	"https://anondata2.blob.core.windows.net/output-data/",
];

const BlobUrlsStep = () => {
	const dispatch = useDispatch<AppDispatch>();
	const inputBlobUrl = useSelector(getInputBlobUrl);
	const outputContainerUrl = useSelector(getOutputContainerUrl);
	const keyVaultUrl = useSelector(getKeyVaultUrl);
	const inputIsFolder = useSelector(getInputIsFolder);

	// Sync to sessionStorage so OutputPage "Save for Later" can read blob URL
	useEffect(() => {
		if (inputBlobUrl.trim()) {
			sessionStorage.setItem("spider.blobUrl", inputBlobUrl.trim());
		}
	}, [inputBlobUrl]);

	useEffect(() => {
		if (outputContainerUrl.trim()) {
			sessionStorage.setItem("spider.outputContainerUrl", outputContainerUrl.trim());
		}
	}, [outputContainerUrl]);

	const inputMalformed = inputBlobUrl.length > 0 && !validateUrl(inputBlobUrl);
	// Folder vs file was chosen on the Data step; the URL has to agree with it.
	const inputProblem =
		inputBlobUrl.trim() && !inputMalformed ? blobInputUrlProblem(inputBlobUrl, inputIsFolder) : null;
	const inputError = inputMalformed || Boolean(inputProblem);
	const folderName = inputIsFolder ? blobFolderName(inputBlobUrl) : "";
	const outputError = outputContainerUrl.length > 0 && !validateUrl(outputContainerUrl);
	const keyVaultError = keyVaultUrl.length > 0 && !validateUrl(keyVaultUrl);

	const canProceed =
		inputBlobUrl.trim().length > 0 &&
		outputContainerUrl.trim().length > 0 &&
		keyVaultUrl.trim().length > 0 &&
		!inputError &&
		!outputError &&
		!keyVaultError;

	const handleConfigureWithAssistant = () => {
		dispatch(requestAutoOpen());
		dispatch(incrementByAmount(6));
	};

	return (
		<div className="formComponent">
			<Typography variant="h5" gutterBottom>
				Data URLs
			</Typography>
			<Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
				Provide the Azure Blob Storage URLs and Key Vault URL for your dataset.
				These will be used when encrypting and submitting to the TEE.
			</Typography>

			<Box sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 700 }}>
				{inputIsFolder && (
					<Alert severity="info">
						<strong>Folder input.</strong> Every encrypted file under this folder is run with the
						configuration built from your sample, so they must all be the same type. Each file is
						encrypted with the key below, the same way a single input file is. Change “one file / a
						folder” on the Data step.
					</Alert>
				)}
				<Autocomplete
					freeSolo
					// The examples are single files: offering one under a folder input
					// would hand the user a URL this step then rejects.
					options={inputIsFolder ? [] : BLOB_URL_OPTIONS}
					inputValue={inputBlobUrl}
					onInputChange={(_, value) => dispatch(setInputBlobUrl(value))}
					renderInput={(params) => (
						<TextField
							{...params}
							fullWidth
							label={inputIsFolder ? "Input folder URL" : "Input Blob URL"}
							required
							variant="outlined"
							placeholder={
								inputIsFolder
									? "https://<account>.blob.core.windows.net/<container>/<folder>/"
									: "https://..."
							}
							error={inputError}
							helperText={
								inputMalformed
									? "Invalid URL format"
									: inputProblem ??
										(inputIsFolder
											? folderName
												? `Folder “${folderName}” — every encrypted file under it, including subfolders`
												: "Folder in Azure Blob Storage holding the encrypted files, ending with /"
											: "URL of the encrypted input dataset in Azure Blob Storage")
							}
						/>
					)}
				/>

				<Autocomplete
					freeSolo
					options={OUTPUT_BLOB_URL_OPTIONS}
					inputValue={outputContainerUrl}
					onInputChange={(_, value) => dispatch(setOutputContainerUrl(value))}
					renderInput={(params) => (
						<TextField
							{...params}
							fullWidth
							label="Output Container URL"
							required
							variant="outlined"
							placeholder="https://..."
							error={outputError}
							helperText={outputError ? "Invalid URL format" : "URL of the Azure Blob Storage container where output will be written"}
						/>
					)}
				/>

				<Autocomplete
					freeSolo
					options={KEY_VAULT_URL_OPTIONS}
					inputValue={keyVaultUrl}
					onInputChange={(_, value) => dispatch(setKeyVaultUrl(value))}
					renderInput={(params) => (
						<TextField
							{...params}
							fullWidth
							label="Key Vault URL"
							required
							variant="outlined"
							placeholder="https://..."
							error={keyVaultError}
							helperText={keyVaultError ? "Invalid URL format" : "Azure Key Vault secret URL for the dataset encryption key"}
						/>
					)}
				/>

				{!canProceed && (inputBlobUrl || outputContainerUrl || keyVaultUrl) && (
					<Alert severity="info" sx={{ mt: 1 }}>
						All three URLs are required to continue.
					</Alert>
				)}
			</Box>

			<div className="buttons">
				<CustomButton
					onClick={() => dispatch(decrement())}
					startIcon={<ArrowBackIcon />}
				>
					Previous
				</CustomButton>

				{/* Replace plain Next with a Privacy Assistant CTA */}
				<Box
					sx={{
						position: "relative",
						display: "inline-flex",
						...(canProceed && {
							"&::before": {
								content: '""',
								position: "absolute",
								inset: -4,
								borderRadius: "14px",
								background: "linear-gradient(135deg, #4f46e5, #7c3aed, #2563eb)",
								animation: "pa-pulse 2.4s ease-in-out infinite",
								zIndex: 0,
							},
							"@keyframes pa-pulse": {
								"0%, 100%": { opacity: 0.35, transform: "scale(1)" },
								"50%": { opacity: 0.65, transform: "scale(1.06)" },
							},
						}),
					}}
				>
					<Button
						variant="contained"
						size="large"
						startIcon={<AutoFixHighIcon sx={{ fontSize: 20 }} />}
						onClick={handleConfigureWithAssistant}
						disabled={!canProceed}
						sx={{
							position: "relative",
							zIndex: 1,
							px: 3,
							py: 1.25,
							background: canProceed
								? "linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)"
								: undefined,
							fontSize: "0.92rem",
							fontWeight: 700,
							borderRadius: "10px",
							textTransform: "none",
							letterSpacing: 0.2,
							boxShadow: canProceed ? "0 4px 20px rgba(79,70,229,0.35)" : undefined,
							"&:hover": canProceed ? {
								background: "linear-gradient(135deg, #4338ca 0%, #6d28d9 100%)",
								boxShadow: "0 6px 28px rgba(79,70,229,0.5)",
								transform: "translateY(-1px)",
							} : {},
							transition: "all 0.2s ease",
						}}
					>
						Configure Privacy Settings
					</Button>
				</Box>
			</div>
		</div>
	);
};

export default BlobUrlsStep;

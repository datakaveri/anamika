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
} from "@/store/blobUrls/blobUrlsSlice";
import {
	Box,
	Typography,
	TextField,
	Autocomplete,
	Alert,
} from "@mui/material";
import CustomButton from "@/components/ReusableComponents/CustomButton/CustomButton";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import { validateUrl } from "@/utils/fileUtils";
import { useEffect } from "react";
import "../styles.scss";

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

const BlobUrlsStep = () => {
	const dispatch = useDispatch<AppDispatch>();
	const inputBlobUrl = useSelector(getInputBlobUrl);
	const outputContainerUrl = useSelector(getOutputContainerUrl);
	const keyVaultUrl = useSelector(getKeyVaultUrl);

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

	const inputError = inputBlobUrl.length > 0 && !validateUrl(inputBlobUrl);
	const outputError = outputContainerUrl.length > 0 && !validateUrl(outputContainerUrl);
	const keyVaultError = keyVaultUrl.length > 0 && !validateUrl(keyVaultUrl);

	const canProceed =
		inputBlobUrl.trim().length > 0 &&
		outputContainerUrl.trim().length > 0 &&
		keyVaultUrl.trim().length > 0 &&
		!inputError &&
		!outputError &&
		!keyVaultError;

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
				<Autocomplete
					freeSolo
					options={BLOB_URL_OPTIONS}
					inputValue={inputBlobUrl}
					onInputChange={(_, value) => dispatch(setInputBlobUrl(value))}
					renderInput={(params) => (
						<TextField
							{...params}
							fullWidth
							label="Input Blob URL"
							required
							variant="outlined"
							placeholder="https://..."
							error={inputError}
							helperText={inputError ? "Invalid URL format" : "URL of the encrypted input dataset in Azure Blob Storage"}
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
				<CustomButton
					onClick={() => dispatch(incrementByAmount(6))}
					endIcon={<ArrowForwardIcon />}
					disabled={!canProceed}
				>
					Next
				</CustomButton>
			</div>
		</div>
	);
};

export default BlobUrlsStep;

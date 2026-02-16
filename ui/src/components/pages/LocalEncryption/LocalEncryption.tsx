//Encryption Service with Direct State Management

import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '@/store/store';
import { encryptFilesThunk } from '@/store/encryption/thunks/encryptFilesThunk';
import { useTeePublicKey } from '@/hooks/useTeePublicKey';
import {
	Box,
	Paper,
	Typography,
	Button,
	Alert,
	CircularProgress,
	Card,
	CardContent,
	Divider,
	Chip,
	Stack,
} from '@mui/material';
import LockIcon from '@mui/icons-material/Lock';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import type { FileMetadata } from '@/types/fileTypes';
import { formatFileSize } from '@/utils/fileUtils';
import './LocalEncryption.scss';

interface EncryptionServiceProps {
	files: {
		config: FileMetadata;
		blobUrl: string;
		keyVaultUrl: string;
		outputContainerUrl: string;
		configData?: unknown;
	};
	onBundleCreated?: (bundle: string, bundleObject: object) => void;
}

export const LocalEncryption = ({ files, onBundleCreated }: EncryptionServiceProps) => {
	const dispatch = useDispatch<AppDispatch>();
	const attestationState = useSelector((state: RootState) => state.attestationStatus);
	const bundleStatus = useSelector((state: RootState) => state.sendBundleToTee.status);
	const bundleError = useSelector((state: RootState) => state.sendBundleToTee.error);
	const encryptionState = useSelector((state: RootState) => state.encryption);

	const isAttestationVerified = attestationState.status === 'verified';
	const isBundleSent = bundleStatus === 'succeeded';

	useTeePublicKey();

	const handleEncrypt = async () => {
		try {
			const result = await dispatch(encryptFilesThunk({
				config: files.config,
				blobUrl: files.blobUrl,
				keyVaultUrl: files.keyVaultUrl,
				outputContainerUrl: files.outputContainerUrl,
				teePublicKey: encryptionState.teePublicKey,
			})).unwrap();

			onBundleCreated?.(result.bundle, result.bundleObject);
		} catch (err) {
			// Error is handled by Redux
		}
	};


	return (
		<Box className="local-encryption__container">
			<Paper elevation={3} className="local-encryption__paper">
				<Box className="local-encryption__header">
					<Typography variant="h4" component="h1" gutterBottom>
						Secure File Encryption
					</Typography>
					<Typography variant="body2" color="text.secondary">
						Encrypt your configuration file with blob and key vault URLs
					</Typography>
				</Box>

				<Divider className="local-encryption__divider" />

				{!isAttestationVerified && (
					<Alert 
						severity="warning" 
						icon={<VerifiedUserIcon />}
						className="local-encryption__attestation-alert"
					>
						<Typography variant="body2">
							MAA Attestation must be verified before encryption can proceed.
						</Typography>
					</Alert>
				)}

				{isAttestationVerified && (
					<Alert 
						severity="success" 
						icon={<VerifiedUserIcon />}
						className="local-encryption__attestation-alert"
					>
						<Typography variant="body2">
							MAA Attestation verified. Encryption is enabled.
						</Typography>
					</Alert>
				)}

				{encryptionState.keyExtractionError && (
					<Alert severity="error" className="local-encryption__key-error-alert">
						<Typography variant="body2">{encryptionState.keyExtractionError}</Typography>
					</Alert>
				)}

				<Card variant="outlined" className="local-encryption__files-card">
					<CardContent className="local-encryption__files-card-content">
						<Typography variant="subtitle1" fontWeight="medium" gutterBottom>
							Configuration Details
						</Typography>
						<Stack spacing={1}>
							<Box className="local-encryption__file-row">
								<Typography variant="body2" color="text.secondary">
									Config
								</Typography>
								<Box className="local-encryption__file-info">
									<Typography variant="body2" fontWeight="medium">
										{files.config.fileName}
									</Typography>
									<Chip label={formatFileSize(files.config.fileSize)} size="small" variant="outlined" />
								</Box>
							</Box>
							<Box className="local-encryption__file-row">
								<Typography variant="body2" color="text.secondary">
									Blob URL
								</Typography>
								<Box className="local-encryption__file-info">
									<Typography variant="body2" fontWeight="medium" sx={{ wordBreak: 'break-all' }}>
										{files.blobUrl}
									</Typography>
								</Box>
							</Box>
							<Box className="local-encryption__file-row">
								<Typography variant="body2" color="text.secondary">
									Key Vault URL
								</Typography>
								<Box className="local-encryption__file-info">
									<Typography variant="body2" fontWeight="medium" sx={{ wordBreak: 'break-all' }}>
										{files.keyVaultUrl}
									</Typography>
								</Box>
							</Box>
							<Box className="local-encryption__file-row">
								<Typography variant="body2" color="text.secondary">
									Output Container URL
								</Typography>
								<Box className="local-encryption__file-info">
									<Typography variant="body2" fontWeight="medium" sx={{ wordBreak: 'break-all' }}>
										{files.outputContainerUrl}
									</Typography>
								</Box>
							</Box>
						</Stack>
					</CardContent>
				</Card>

				{encryptionState.encryptionError && (
					<Alert severity="error" className="local-encryption__error-alert">
						{encryptionState.encryptionError}
					</Alert>
				)}

				{bundleError && (
					<Alert severity="error" className="local-encryption__error-alert">
						{bundleError}
					</Alert>
				)}

				{encryptionState.encryptedBundle && (
					<Alert 
						severity="success" 
						icon={<CheckCircleIcon />}
						className="local-encryption__success-alert"
					>
						<Typography variant="body2" fontWeight="medium" gutterBottom>
							Encryption Successful!
						</Typography>
						<Typography variant="body2" color="text.secondary">
							Bundle size: {formatFileSize(encryptionState.bundleSize || 0)}
						</Typography>
					</Alert>
				)}

				{isBundleSent && (
					<Alert severity="success" className="local-encryption__bundle-sent-alert">
						<Box className="local-encryption__bundle-sent-content">
							<CheckCircleIcon />
							<Typography variant="body2">
								Bundle successfully sent to TEE
							</Typography>
						</Box>
					</Alert>
				)}

				{!encryptionState.encryptedBundle ? (
					<Box className="local-encryption__encrypt-button-container">
						<Button
							variant="contained"
							size="large"
							startIcon={encryptionState.isEncrypting ? <CircularProgress size={20} /> : <LockIcon />}
							onClick={handleEncrypt}
							disabled={encryptionState.isEncrypting || !encryptionState.teePublicKey.trim() || !isAttestationVerified}
							className="local-encryption__encrypt-button"
						>
							{encryptionState.isEncrypting ? 'Encrypting...' : 'Encrypt Files'}
						</Button>
					</Box>
				) : null}

			</Paper>
		</Box>
	);
};

export default LocalEncryption;
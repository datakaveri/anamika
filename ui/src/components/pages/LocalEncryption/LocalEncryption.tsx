//Encryption Service with Direct State Management

import { useState } from 'react';
import {
	Box,
	Paper,
	Typography,
	TextField,
	Button,
	Alert,
	CircularProgress,
	Card,
	CardContent,
	Divider,
} from '@mui/material';
import LockIcon from '@mui/icons-material/Lock';
import DownloadIcon from '@mui/icons-material/Download';
import type { EncryptionResponse } from '@/types/encryptionTypes';
import type { FileMetadata } from '@/types/fileTypes';
import { formatFileSize, downloadFile, getErrorMessage } from '@/utils/fileUtils';
import './LocalEncryption.scss';

interface EncryptionServiceProps {
	files: {
		sshKey: FileMetadata;
		symmetricKey: FileMetadata;
		config: FileMetadata;
		configData?: any; // Optional
	};
}

export const LocalEncryption = ({ files }: EncryptionServiceProps) => {
	const [teePublicKey, setTeePublicKey] = useState<string>('');
	const [isEncrypting, setIsEncrypting] = useState(false);
	const [encryptedBundle, setEncryptedBundle] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);

	const handleEncrypt = async () => {
		setIsEncrypting(true);

		try {
			let worker: Worker;
			try {
				worker = new Worker(
					new URL('../../ReusableComponents/EncryptionWorker/encryptionWorker.ts', import.meta.url),
					{ type: 'module' }
				);
			} catch (workerError) {
				throw new Error(`Failed to create encryption worker: ${getErrorMessage(workerError)}`);
			}

			const encryptionPromise = new Promise<EncryptionResponse>(
				(resolve, reject) => {
					const timeout = setTimeout(() => {
						worker.terminate();
						reject(new Error('Encryption timeout (30s)'));
					}, 30000);

					worker.onmessage = (event: MessageEvent<EncryptionResponse>) => {
						clearTimeout(timeout);
						resolve(event.data);
					};

					worker.onerror = (error) => {
						clearTimeout(timeout);
						reject(new Error(`Worker error: ${error.message || 'Unknown worker error'}`));
					};

					worker.onmessageerror = () => {
						clearTimeout(timeout);
						reject(new Error('Worker message error - data could not be serialized'));
					};

					worker.postMessage(
						{
							type: 'encrypt',
							sshKey: files.sshKey.arrayBuffer,
							symmetricKey: files.symmetricKey.arrayBuffer,
							config: files.config.arrayBuffer,
							teePublicKey: teePublicKey.trim(),
						},
						[
							files.sshKey.arrayBuffer,
							files.symmetricKey.arrayBuffer,
							files.config.arrayBuffer,
						]
					);
				}
			);

			const result = await encryptionPromise;

			if (result.type === 'success' && result.bundle) {
				const finalBundle = {
					version: '1.0',
					timestamp: new Date().toISOString(),
					encryption: {
						algorithm: 'Fernet',
						keyWrapping: 'RSA-OAEP-SHA256',
						description: 'Files encrypted with Fernet, key wrapped with RSA',
					},
					payload: {
						encryptedFiles: {
							sshKey: result.bundle.encryptedFiles.sshKey,
							symmetricKey: result.bundle.encryptedFiles.symmetricKey,
							config: result.bundle.encryptedFiles.config,
						},
						wrappedKey: result.bundle.encryptedFernetKey,
					},
					metadata: {
						fileNames: {
							sshKey: files.sshKey.fileName,
							symmetricKey: files.symmetricKey.fileName,
							config: files.config.fileName,
						},
						originalSizes: {
							sshKey: files.sshKey.fileSize,
							symmetricKey: files.symmetricKey.fileSize,
							config: files.config.fileSize,
						},
					},
				};

				const bundleJson = JSON.stringify(finalBundle, null, 2);
				setEncryptedBundle(bundleJson);
			} else {
				throw new Error(result.error || 'Encryption failed');
			}
		} catch (err) {
			setError(getErrorMessage(err) || 'Encryption failed');
		} finally {
			setIsEncrypting(false);
		}
	};

	const handleDownload = () => {
		if (encryptedBundle) {
			const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
			downloadFile(encryptedBundle, `encrypted-bundle-${timestamp}.json`);
		}
	};

	const handleReset = () => {
		setEncryptedBundle(null);
		setError(null);
	};

	return (
		<Box className="local-encryption__container">
			<Paper elevation={3} className="local-encryption__paper">
				<Box className="local-encryption__header">
					<Typography variant="h4" component="h1">
						Secure File Encryption
					</Typography>
				</Box>

				<Typography variant="body1" color="text.secondary" className="local-encryption__description">
					Encrypt your SSH key, symmetric key, and configuration file
				</Typography>

				<Divider className="local-encryption__divider" />

				<Card variant="outlined" className="local-encryption__files-card">
					<CardContent>
						<Typography variant="h6" gutterBottom>
							Files to Encrypt
						</Typography>
						<Box className="local-encryption__files-list">
							<Typography variant="body2" className="local-encryption__file-item">
								✓ SSH Key: {files.sshKey.fileName} ({formatFileSize(files.sshKey.fileSize)})
							</Typography>
							<Typography variant="body2" className="local-encryption__file-item">
								✓ Symmetric Key: {files.symmetricKey.fileName} ({formatFileSize(files.symmetricKey.fileSize)})
							</Typography>
							<Typography variant="body2" className="local-encryption__file-item">
								✓ Config: {files.config.fileName} ({formatFileSize(files.config.fileSize)})
							</Typography>
						</Box>
					</CardContent>
				</Card>

				<Box className="local-encryption__tee-key-section">
					<Typography variant="h6" gutterBottom>
						TEE Public Key (RSA-OAEP)
					</Typography>
					<Typography variant="body2" color="text.secondary" className="local-encryption__tee-key-description">
						Paste the TEE's RSA public key in PEM format. 
					</Typography>
					<TextField
						fullWidth
						multiline
						rows={6}
						value={teePublicKey}
						onChange={(e) => setTeePublicKey(e.target.value)}
						disabled={isEncrypting || !!encryptedBundle}
						variant="outlined"
						placeholder="-----BEGIN PUBLIC KEY-----&#10;...&#10;-----END PUBLIC KEY-----"
						className="local-encryption__tee-key-input"
					/>
				</Box>

				{error && (
					<Alert severity="error" className="local-encryption__error-alert">
						{error}
					</Alert>
				)}

				{encryptedBundle && (
					<Card variant="outlined" className="local-encryption__success-card">
						<CardContent>
							<Typography variant="h6" gutterBottom className="local-encryption__success-title">
								Encryption Successful!
							</Typography>
							<Typography variant="body2" color="text.secondary">
								Bundle size: {formatFileSize(encryptedBundle.length)}
							</Typography>
						</CardContent>
					</Card>
				)}

				<Box className="local-encryption__actions">
					{!encryptedBundle ? (
						<Button
							variant="contained"
							size="large"
							startIcon={isEncrypting ? <CircularProgress size={20} /> : <LockIcon />}
							onClick={handleEncrypt}
							disabled={isEncrypting || !teePublicKey.trim()}
							className="local-encryption__encrypt-button"
						>
							{isEncrypting ? 'Encrypting...' : 'Encrypt Files'}
						</Button>
					) : (
						<>
							<Button
								variant="contained"
								size="large"
								startIcon={<DownloadIcon />}
								onClick={handleDownload}
								color="success"
								className="local-encryption__download-button"
							>
								Download Bundle
							</Button>
							<Button
								variant="outlined"
								size="large"
								onClick={handleReset}
								className="local-encryption__reset-button"
							>
								Encrypt Again
							</Button>
						</>
					)}
				</Box>
			</Paper>
		</Box>
	);
};

export default LocalEncryption;
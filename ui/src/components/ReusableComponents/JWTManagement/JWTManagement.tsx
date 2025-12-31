import React, { useState } from 'react';
import {
	Dialog,
	DialogTitle,
	DialogContent,
	DialogActions,
	Button,
	Box,
	Typography,
	Chip,
	IconButton,
	Table,
	TableBody,
	TableCell,
	TableContainer,
	TableHead,
	TableRow,
	Paper,
	CircularProgress,
	Alert,
	Tooltip,
	TextField,
} from '@mui/material';
import {
	Close as CloseIcon,
	ContentCopy as ContentCopyIcon,
	Delete as DeleteIcon,
	Refresh as RefreshIcon,
	Visibility as VisibilityIcon,
	Download as DownloadIcon,
} from '@mui/icons-material';
import { useSelector, useDispatch } from 'react-redux';
import { RootState, AppDispatch } from '@/store/store';
import { fetchFreshJwt, removeJwt, JwtEntry } from '@/store/jwtManagement/jwtManagementSlice';
import { formatTimestamp } from '@/utils/formatTimestamp';
import { downloadFile } from '@/utils/fileUtils';
import './JWTManagement.scss';

interface JWTManagementProps {
	open: boolean;
	onClose: () => void;
}

const JWTManagement: React.FC<JWTManagementProps> = ({ open, onClose }) => {
	const dispatch = useDispatch<AppDispatch>();
	const { jwtList, loading, error } = useSelector(
		(state: RootState) => state.jwtManagement
	);

	const [copiedId, setCopiedId] = useState<string | null>(null);
	const [viewDialogOpen, setViewDialogOpen] = useState(false);
	const [selectedJwt, setSelectedJwt] = useState<JwtEntry | null>(null);

	const handleFetchFreshJwt = async () => {
		const result = await dispatch(fetchFreshJwt());
		if (fetchFreshJwt.rejected.match(result)) {
			console.error('Failed to fetch fresh JWT:', result.error);
		}
	};

	const handleCopyJwt = async (jwt: string, id: string) => {
		try {
			await navigator.clipboard.writeText(jwt);
			setCopiedId(id);
			setTimeout(() => setCopiedId(null), 2000);
		} catch (err) {
			console.error('Failed to copy JWT:', err);
		}
	};

	const handleDeleteJwt = (id: string) => {
		dispatch(removeJwt(id));
	};

	const handleViewJwt = (jwt: JwtEntry) => {
		setSelectedJwt(jwt);
		setViewDialogOpen(true);
	};

	const handleCloseViewDialog = () => {
		setViewDialogOpen(false);
		setSelectedJwt(null);
	};

	const handleDownloadJwt = (jwt: JwtEntry) => {
		const filename = `jwt-${jwt.source}-${new Date(jwt.timestamp).toISOString().split('T')[0]}.txt`;
		downloadFile(jwt.token, filename, 'text/plain');
	};

	const sourceConfig = {
		attestation: { label: 'Attestation', color: 'primary' as const },
		fresh: { label: 'Fresh', color: 'success' as const },
	};

	return (
		<Dialog
			open={open}
			onClose={onClose}
			maxWidth="lg"
			fullWidth
			PaperProps={{
				className: 'jwt-management-dialog-paper',
			}}
		>
			<DialogTitle>
				<Box className="jwt-management-title-container">
					<Typography variant="h6">JWT Management</Typography>
					<IconButton onClick={onClose} size="small">
						<CloseIcon />
					</IconButton>
				</Box>
			</DialogTitle>

			<DialogContent>
				<Box className="jwt-management-content-container">
					<Button
						variant="contained"
						startIcon={loading === 'pending' ? <CircularProgress size={16} /> : <RefreshIcon />}
						onClick={handleFetchFreshJwt}
						disabled={loading === 'pending'}
						className="jwt-management-fetch-button"
					>
						Fetch Fresh JWT
					</Button>
				</Box>

				{error && (
					<Alert severity="error" className="jwt-management-error-alert">
						{error}
					</Alert>
				)}

				{jwtList.length === 0 ? (
					<Box className="jwt-management-empty-state">
						<Typography variant="body1" color="text.secondary">
							No JWTs available
						</Typography>
						<Typography variant="body2" color="text.secondary" className="jwt-management-empty-state-text">
							JWTs from attestation will appear here automatically, or fetch a fresh JWT using the button above.
						</Typography>
					</Box>
				) : (
					<TableContainer component={Paper} variant="outlined">
						<Table>
							<TableHead>
								<TableRow>
									<TableCell>Source</TableCell>
									<TableCell>Timestamp</TableCell>
									<TableCell>Expires</TableCell>
									<TableCell>Issuer</TableCell>
									<TableCell align="right">Actions</TableCell>
								</TableRow>
							</TableHead>
							<TableBody>
								{jwtList.map((jwt: JwtEntry) => (
									<TableRow key={jwt.id} hover>
										<TableCell>
											<Chip
												label={sourceConfig[jwt.source].label}
												color={sourceConfig[jwt.source].color}
												size="small"
											/>
										</TableCell>
										<TableCell>
											<Typography variant="body2">
												{formatTimestamp(jwt.timestamp / 1000)}
											</Typography>
										</TableCell>
										<TableCell>
											<Typography variant="body2" color={jwt.expiration ? 'text.primary' : 'text.secondary'}>
												{jwt.expiration ? formatTimestamp(jwt.expiration / 1000) : 'N/A'}
											</Typography>
										</TableCell>
										<TableCell>
											<Typography variant="body2">
												{jwt.issuer || 'N/A'}
											</Typography>
										</TableCell>
										<TableCell align="right">
											<Box className="jwt-management-actions-container">
												<Tooltip title="View JWT">
													<IconButton
														size="small"
														onClick={() => handleViewJwt(jwt)}
														color="primary"
													>
														<VisibilityIcon fontSize="small" />
													</IconButton>
												</Tooltip>
												<Tooltip title="Download JWT">
													<IconButton
														size="small"
														onClick={() => handleDownloadJwt(jwt)}
														color="primary"
													>
														<DownloadIcon fontSize="small" />
													</IconButton>
												</Tooltip>
												<Tooltip title={copiedId === jwt.id ? 'Copied!' : 'Copy JWT'}>
													<IconButton
														size="small"
														onClick={() => handleCopyJwt(jwt.token, jwt.id)}
														color={copiedId === jwt.id ? 'success' : 'default'}
													>
														<ContentCopyIcon fontSize="small" />
													</IconButton>
												</Tooltip>
												<Tooltip title="Delete JWT">
													<IconButton
														size="small"
														onClick={() => handleDeleteJwt(jwt.id)}
														color="error"
													>
														<DeleteIcon fontSize="small" />
													</IconButton>
												</Tooltip>
											</Box>
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</TableContainer>
				)}
			</DialogContent>

			<DialogActions>
				<Button onClick={onClose}>Close</Button>
			</DialogActions>

			{/* View JWT Dialog */}
			<Dialog
				open={viewDialogOpen}
				onClose={handleCloseViewDialog}
				maxWidth="md"
				fullWidth
			>
				<DialogTitle>
					<Box className="jwt-management-view-dialog-title">
						<Typography variant="h6">JWT Token</Typography>
						<IconButton onClick={handleCloseViewDialog} size="small">
							<CloseIcon />
						</IconButton>
					</Box>
				</DialogTitle>
				<DialogContent>
					{selectedJwt && (
						<Box>
							<Box className="jwt-management-view-dialog-content">
								<Typography variant="body2" color="text.secondary" gutterBottom>
									Source: <Chip label={sourceConfig[selectedJwt.source].label} color={sourceConfig[selectedJwt.source].color} size="small" />
								</Typography>
								<Typography variant="body2" color="text.secondary" gutterBottom>
									Timestamp: {formatTimestamp(selectedJwt.timestamp / 1000)}
								</Typography>
								{selectedJwt.expiration && (
									<Typography variant="body2" color="text.secondary" gutterBottom>
										Expires: {formatTimestamp(selectedJwt.expiration / 1000)}
									</Typography>
								)}
								{selectedJwt.issuer && (
									<Typography variant="body2" color="text.secondary" gutterBottom>
										Issuer: {selectedJwt.issuer}
									</Typography>
								)}
							</Box>
							<TextField
								fullWidth
								multiline
								rows={8}
								value={selectedJwt.token}
								label="JWT Token"
								variant="outlined"
								InputProps={{
									readOnly: true,
								}}
								className="jwt-management-jwt-token-field"
							/>
						</Box>
					)}
				</DialogContent>
				<DialogActions>
					<Button onClick={handleCloseViewDialog}>Close</Button>
					{selectedJwt && (
						<>
							<Button
								startIcon={<DownloadIcon />}
								onClick={() => handleDownloadJwt(selectedJwt)}
								variant="contained"
							>
								Download
							</Button>
							<Button
								startIcon={<ContentCopyIcon />}
								onClick={() => handleCopyJwt(selectedJwt.token, selectedJwt.id)}
								variant="outlined"
							>
								Copy
							</Button>
						</>
					)}
				</DialogActions>
			</Dialog>
		</Dialog>
	);
};

export default JWTManagement;

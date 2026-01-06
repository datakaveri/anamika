import { useEffect, useRef, useCallback } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { incrementByAmount, decrement } from '@/store/counter/counterSlice';
import {
	Box,
	Paper,
	Typography,
	Alert,
	CircularProgress,
	Card,
	CardContent,
	Divider,
	Chip,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CustomButton from '@/components/ReusableComponents/CustomButton/CustomButton';
import { RootState, AppDispatch } from '@/store/store';
import { setVerifying, setVerified, setVerificationFailed, type AttestationStatus as AttestationStatusType } from '@/store/attestationStatus/attestationStatusSlice';
import { fetchJwtFromTee } from '@/store/fetchJWT/fetchJWTSlice';
import { verifyJwtWithMAA } from '@/components/ReusableComponents/MAAVerification/MAAVerification';
import './AttestationStatus.scss';
import { STATUS_CONFIG } from './Status_config';
import { formatTimestamp } from '@/utils/formatTimestamp';

interface AttestationStatusProps {
	onVerificationSuccess?: () => void;
}

const renderStatusIcon = (status: AttestationStatusType) => {
	switch (status) {
		case 'verifying':
			return <CircularProgress size={48} />;
		case 'idle':
			return <HourglassEmptyIcon color="disabled" sx={{ fontSize: 48 }} />;
		case 'verified':
			return <CheckCircleIcon color="success" sx={{ fontSize: 48 }} />;
		case 'failed':
			return <ErrorIcon color="error" sx={{ fontSize: 48 }} />;
	}
};

export const AttestationStatus = ({ onVerificationSuccess }: AttestationStatusProps) => {
	const dispatch = useDispatch<AppDispatch>();
	const jwtToken = useSelector((state: RootState) => state.jwt.token);
	const jwtStatus = useSelector((state: RootState) => state.jwt.status);
	const jwtError = useSelector((state: RootState) => state.jwt.error);
	const jwtWaitingMessage = useSelector((state: RootState) => state.jwt.waitingMessage);
	const attestationStatus = useSelector((state: RootState) => state.attestationStatus.status);
	const attestationError = useSelector((state: RootState) => state.attestationStatus.error);
	const verificationDetails = useSelector((state: RootState) => state.attestationStatus.verificationDetails);
	const abortControllerRef = useRef<AbortController | null>(null);
	const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);

	const isVerified = attestationStatus === 'verified';
	const isWaitingForJwt = jwtStatus === 'waiting' || jwtStatus === 'loading';
	const statusConfig = STATUS_CONFIG[attestationStatus];

	const verifyToken = useCallback(async (token: string) => {
		// Abort any previous verification attempt
		abortControllerRef.current?.abort();
		abortControllerRef.current = new AbortController();
		const signal = abortControllerRef.current.signal;

		try {
			dispatch(setVerifying());
			const result = await verifyJwtWithMAA(token);

			if (signal.aborted) {
				return;
			}

			dispatch(setVerified({
				issuer: result.issuer,
				exp: result.exp,
				iat: result.iat,
				claims: result.claims,
			}));
		} catch (error: unknown) {
			if (signal.aborted) {
				return;
			}
			const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
			dispatch(setVerificationFailed(`JWT verification failed: ${errorMessage}`));
		}
	}, [dispatch]);

	// Poll for JWT token until it's available
	useEffect(() => {
		if (pollingIntervalRef.current) {
			clearInterval(pollingIntervalRef.current);
			pollingIntervalRef.current = null;
		}

		if ((jwtStatus === 'idle' && !jwtToken) || jwtStatus === 'waiting') {
			dispatch(fetchJwtFromTee());
		}

		if (jwtStatus === 'waiting' && !jwtToken) {
			pollingIntervalRef.current = setInterval(() => {
				dispatch(fetchJwtFromTee());
			}, 3000);
		}

		return () => {
			if (pollingIntervalRef.current) {
				clearInterval(pollingIntervalRef.current);
				pollingIntervalRef.current = null;
			}
		};
	}, [dispatch, jwtStatus, jwtToken]);

	useEffect(() => {
		const shouldVerify = 
			jwtToken &&
			jwtStatus === 'succeeded' &&
			attestationStatus !== 'verifying' &&
			attestationStatus !== 'verified' &&
			attestationStatus !== 'failed';

		if (shouldVerify) {
			verifyToken(jwtToken);
		}

		return () => {
			if (!jwtToken || jwtStatus !== 'succeeded') {
				abortControllerRef.current?.abort();
			}
		};
	}, [jwtToken, jwtStatus, attestationStatus, verifyToken]);

	useEffect(() => {
		if (isVerified) {
			onVerificationSuccess?.();
		}
	}, [isVerified, onVerificationSuccess]);

	const handleProceed = () => {
		dispatch(incrementByAmount(7));
	};

	const handlePrevious = () => {
		dispatch(decrement());
	};

	return (
		<Box className="attestation-status__container">
			<Paper elevation={3} className="attestation-status__paper">
				<Box className="attestation-status__header">
					<Typography variant="h4" component="h1">
						MAA Attestation Status
					</Typography>
				</Box>

				<Divider className="attestation-status__divider" />

				<Box className="attestation-status__status-section">
					<Box className="attestation-status__icon-container">
						{isWaitingForJwt ? (
							<CircularProgress size={48} />
						) : (
							renderStatusIcon(attestationStatus)
						)}
					</Box>
					<Typography 
						variant="h5" 
						color={isWaitingForJwt ? 'info.main' : `${statusConfig.color}.main`} 
						className="attestation-status__status-text"
					>
						{isWaitingForJwt ? 'Waiting for JWT Token...' : statusConfig.text}
					</Typography>
					<Chip
						label={isWaitingForJwt ? 'WAITING' : attestationStatus.toUpperCase()}
						color={isWaitingForJwt ? 'info' : (statusConfig.color === 'default' ? undefined : statusConfig.color)}
						variant="outlined"
						className="attestation-status__status-chip"
					/>
				</Box>

				{(attestationError || (jwtError && jwtStatus !== 'waiting')) && (
					<Alert severity="error" className="attestation-status__error-alert">
						<Typography variant="body1" fontWeight="bold">
							{attestationError ? 'Verification Error:' : 'JWT Fetch Error:'}
						</Typography>
						<Typography variant="body2">{attestationError || jwtError}</Typography>
					</Alert>
				)}

				{verificationDetails && (
					<Card variant="outlined" className="attestation-status__details-card">
						<CardContent>
							<Typography variant="h6" gutterBottom>
								Verification Details
							</Typography>
							<Divider sx={{ mb: 2 }} />
							<Box className="attestation-status__details-grid">
								<Box className="attestation-status__detail-item">
									<Typography variant="body2" color="text.secondary">
										Issuer:
									</Typography>
									<Typography variant="body1" fontWeight="medium">
										{verificationDetails.issuer || 'N/A'}
									</Typography>
								</Box>
								<Box className="attestation-status__detail-item">
									<Typography variant="body2" color="text.secondary">
										Issued At:
									</Typography>
									<Typography variant="body1" fontWeight="medium">
										{formatTimestamp(verificationDetails.issuedAt)}
									</Typography>
								</Box>
								<Box className="attestation-status__detail-item">
									<Typography variant="body2" color="text.secondary">
										Expires At:
									</Typography>
									<Typography variant="body1" fontWeight="medium">
										{formatTimestamp(verificationDetails.expiration)}
									</Typography>
								</Box>
							</Box>
							{/* {verificationDetails.claims && Object.keys(verificationDetails.claims).length > 0 && (
								<Box className="attestation-status__claims-section">
									<Typography variant="subtitle2" color="text.secondary" sx={{ mt: 2, mb: 1 }}>
										Additional Claims:
									</Typography>
									<Box className="attestation-status__claims-list">
										{Object.entries(verificationDetails.claims).map(([key, value]) => (
											<Box key={key} className="attestation-status__claim-item">
												<Typography variant="body2" fontWeight="medium">
													{key}:
												</Typography>
												<Typography variant="body2" color="text.secondary">
													{typeof value === 'object' ? JSON.stringify(value) : String(value)}
												</Typography>
											</Box>
										))}
									</Box>
								</Box>
							)} */}
						</CardContent>
					</Card>
				)}

				{isWaitingForJwt && (
					<Alert severity="info" className="attestation-status__info-alert">
						<Box display="flex" alignItems="center" gap={1}>
							<CircularProgress size={16} />
							<Typography variant="body2">
								{jwtWaitingMessage || 'Waiting for JWT token to be generated. Deployment in progress...'}
							</Typography>
						</Box>
						<Typography variant="body2" sx={{ mt: 1, fontSize: '0.875rem' }}>
							Waiting for JWT token to be generated...
						</Typography>
					</Alert>
				)}

				{attestationStatus === 'idle' && !isWaitingForJwt && jwtToken && (
					<Alert severity="info" className="attestation-status__info-alert">
						<Typography variant="body2">
							JWT token received. Verification will begin automatically...
						</Typography>
					</Alert>
				)}

				<Box sx={{ mt: 3, display: 'flex', justifyContent: 'center', gap: 2 }}>
					<CustomButton
						startIcon={<ArrowBackIcon />}
						onClick={handlePrevious}
					>
						Previous
					</CustomButton>
					{isVerified && (
						<CustomButton
							endIcon={<ArrowForwardIcon />}
							onClick={handleProceed}
							color="#009e5f"
						>
							Proceed to Encryption
						</CustomButton>
					)}
				</Box>
			</Paper>
		</Box>
	);
};

export default AttestationStatus;

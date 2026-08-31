import { useEffect, useContext } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { FormValuesContext } from '@/components/pages';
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
import RefreshIcon from '@mui/icons-material/Refresh';
import CustomButton from '@/components/ReusableComponents/CustomButton/CustomButton';
import { RootState, AppDispatch } from '@/store/store';
import {
	setVerifying,
	setVerified,
	setVerificationFailed,
	type AttestationStatus as AttestationStatusType,
} from '@/store/attestationStatus/attestationStatusSlice';
import { fetchAttestation } from '@/store/fleet/fleetSlice';
import './AttestationStatus.scss';
import { STATUS_CONFIG } from './Status_config';
import { formatTimestamp } from '@/utils/formatTimestamp';
import { issuer } from '@/environments/environments';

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
	const values = useContext(FormValuesContext);
	const isDPFlow = values?.operations?.includes('dp');

	const fleetStatus = useSelector((state: RootState) => state.fleet.status);
	const fleetError = useSelector((state: RootState) => state.fleet.error);
	const middleware = useSelector((state: RootState) => state.fleet.middleware);
	const attestationStatus = useSelector((state: RootState) => state.attestationStatus.status);
	const attestationError = useSelector((state: RootState) => state.attestationStatus.error);
	const verificationDetails = useSelector(
		(state: RootState) => state.attestationStatus.verificationDetails
	);

	const isVerified = attestationStatus === 'verified';
	const isVerifying = fleetStatus === 'loading';
	const statusConfig = STATUS_CONFIG[attestationStatus];

	/**
	 * Attestation is a hard gate.
	 *
	 * It carries more weight than it used to. The middleware now holds the private
	 * key this browser wraps its data key to, so it CAN decrypt user data — the
	 * previous design was arranged so that it provably could not. That property
	 * was deliberately traded for one where the middleware is trusted BECAUSE IT
	 * IS ATTESTED, and this check is the only thing standing behind the trade.
	 */
	const canProceed = isVerified;

	useEffect(() => {
		if (fleetStatus === 'idle') {
			dispatch(fetchAttestation());
		}
	}, [dispatch, fleetStatus]);

	// The verification itself lives in fetchAttestation: signature against the
	// pinned MAA issuer, hardware policy, and the check that the advertised key
	// matches the one inside the token. This mirrors the outcome into the
	// attestation slice that the rest of the flow reads.
	useEffect(() => {
		if (fleetStatus === 'loading') {
			dispatch(setVerifying());
			return;
		}
		if (fleetStatus === 'verified' && middleware) {
			dispatch(
				setVerified({
					issuer: issuer.url,
					exp: middleware.jwtExp,
					iat: Math.floor(Date.now() / 1000),
					claims: {},
				})
			);
			return;
		}
		if (fleetStatus === 'failed' && fleetError) {
			dispatch(setVerificationFailed(fleetError));
		}
	}, [dispatch, fleetStatus, fleetError, middleware]);

	useEffect(() => {
		if (isVerified) {
			onVerificationSuccess?.();
		}
	}, [isVerified, onVerificationSuccess]);

	const handleProceed = () => {
		dispatch(incrementByAmount(isDPFlow ? 9 : 8));
	};

	const handlePrevious = () => {
		dispatch(isDPFlow ? incrementByAmount(7) : decrement());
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
						{isVerifying ? <CircularProgress size={48} /> : renderStatusIcon(attestationStatus)}
					</Box>
					<Typography
						variant="h5"
						color={isVerifying ? 'info.main' : `${statusConfig.color}.main`}
						className="attestation-status__status-text"
					>
						{isVerifying ? 'Verifying the middleware…' : statusConfig.text}
					</Typography>
					<Chip
						label={isVerifying ? 'VERIFYING' : attestationStatus.toUpperCase()}
						color={
							isVerifying
								? 'info'
								: statusConfig.color === 'default'
								? undefined
								: statusConfig.color
						}
						variant="outlined"
						className="attestation-status__status-chip"
					/>
				</Box>

				{attestationError && (
					<Alert severity="error" className="attestation-status__error-alert">
						<Typography variant="body1" fontWeight="bold">
							Verification Error:
						</Typography>
						<Typography variant="body2">{attestationError}</Typography>
						<Typography variant="body2" sx={{ mt: 1 }}>
							Nothing will be uploaded until this succeeds. If the middleware was just
							deployed it may still be re-keying — retry in a moment.
						</Typography>
						<Box sx={{ mt: 2 }}>
							<CustomButton
								startIcon={<RefreshIcon />}
								onClick={() => dispatch(fetchAttestation())}
							>
								Retry verification
							</CustomButton>
						</Box>
					</Alert>
				)}

				{fleetStatus === 'verified' && middleware && (
					<Alert
						severity={middleware.codeIdentityVerified ? 'success' : 'warning'}
						className="attestation-status__info-alert"
					>
						<Typography variant="body2" fontWeight="medium">
							Middleware attested — genuine, non-debuggable SEV-SNP confidential VM
						</Typography>
						<Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
							Key fingerprint: {middleware.fingerprint.slice(0, 32)}…
						</Typography>
						{!middleware.codeIdentityVerified && (
							<Typography variant="body2" sx={{ mt: 1 }}>
								The hardware is verified, but <strong>which code is running</strong> was
								not: the expected launch measurement and PCR values are not published
								yet. This proves a real confidential VM, not that it is our middleware.
							</Typography>
						)}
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
						</CardContent>
					</Card>
				)}

				{isVerifying && (
					<Alert severity="info" className="attestation-status__info-alert">
						<Box display="flex" alignItems="center" gap={1}>
							<CircularProgress size={16} />
							<Typography variant="body2">
								Fetching the middleware's attestation token and verifying it…
							</Typography>
						</Box>
					</Alert>
				)}

				<Box sx={{ mt: 3, display: 'flex', justifyContent: 'center', gap: 2 }}>
					<CustomButton startIcon={<ArrowBackIcon />} onClick={handlePrevious}>
						Previous
					</CustomButton>
					{canProceed && (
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

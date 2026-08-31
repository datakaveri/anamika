import { useEffect, useState, useContext } from 'react';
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
import CustomButton from '@/components/ReusableComponents/CustomButton/CustomButton';
import { RootState, AppDispatch } from '@/store/store';
import { setVerifying, setVerified, setVerificationFailed, resetAttestation, type AttestationStatus as AttestationStatusType } from '@/store/attestationStatus/attestationStatusSlice';
import { fetchFleetKeys, setWarmState } from '@/store/fleet/fleetSlice';
import { warmFleetApi } from '@/store/jobs/thunks/jobsApi';
import './AttestationStatus.scss';
import { STATUS_CONFIG } from './Status_config';
import { formatTimestamp } from '@/utils/formatTimestamp';
import { issuer } from '@/environments/environments';

/** How often to re-check whether the booting enclave has attested. */
const ENCLAVE_POLL_MS = 5000;
/** Past this, stop spinning and let the user take the cold-start path. */
const ENCLAVE_POLL_TIMEOUT_MS = 4 * 60 * 1000;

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
	const [enclaveWaitTimedOut, setEnclaveWaitTimedOut] = useState(false);
	const [requestingEnclave, setRequestingEnclave] = useState(false);
	const values = useContext(FormValuesContext);
	const isDPFlow = values?.operations?.includes('dp');
	const fleetStatus = useSelector((state: RootState) => state.fleet.status);
	const fleetError = useSelector((state: RootState) => state.fleet.error);
	const verifiedTees = useSelector((state: RootState) => state.fleet.verified);
	const rejectedTees = useSelector((state: RootState) => state.fleet.rejected);
	const fleetTotal = useSelector((state: RootState) => state.fleet.total);
	const attestationStatus = useSelector((state: RootState) => state.attestationStatus.status);
	const attestationError = useSelector((state: RootState) => state.attestationStatus.error);
	const verificationDetails = useSelector((state: RootState) => state.attestationStatus.verificationDetails);

	const warmState = useSelector((state: RootState) => state.fleet.warmState);

	const attestationIssuer = issuer.url;
	const isVerified = attestationStatus === 'verified';
	// Everything is powered down. Nothing to attest yet, and nothing wrong.
	const isColdFleet = fleetStatus === 'cold';
	// An enclave was asked for and has not finished booting. Distinct from a cold
	// fleet nobody has asked anything of: here there is something to wait for.
	const isWaitingForEnclave = isColdFleet && warmState === 'requested';

	/**
	 * Attestation is a hard gate. No enclave verified, no going forward.
	 *
	 * A cold fleet used to be allowed through here, on the grounds that the
	 * cold-start path attests the assigned enclave before wrapping anything, so
	 * the key was never exposed to an unverified enclave either way. That is
	 * still true, but it put the verification somewhere the user could not see
	 * it — they would leave this screen having been told nothing was checked.
	 * Holding the gate here means "attested" always means attested by the time
	 * you moved on.
	 */
	const canProceed = isVerified;
	const isWaitingForFleet = fleetStatus === 'loading';
	const statusConfig = STATUS_CONFIG[attestationStatus];

	// Attestation is now a fleet-wide operation: fetchFleetKeys verifies every
	// enclave's token (signature, issuer, launch measurement, PCRs, and that the
	// key in the token matches the one the middleware advertises) and returns only
	// the survivors. This page reports that outcome rather than verifying a single
	// enclave's JWT itself.
	useEffect(() => {
		if (fleetStatus === 'idle') {
			dispatch(fetchFleetKeys());
		}
	}, [dispatch, fleetStatus]);

	/**
	 * Re-check while an enclave boots.
	 *
	 * A confidential VM takes a couple of minutes to start and attest, and
	 * /fleet/keys is the only thing that reports when it has. Polling is cheap
	 * here: with a cold fleet the response is an empty list and no signature
	 * verification runs at all.
	 *
	 * Bounded rather than indefinite — if the enclave never arrives the user can
	 * still proceed and take the cold-start path, so spinning forever would hide
	 * a working escape behind a spinner.
	 */
	useEffect(() => {
		if (!isWaitingForEnclave) {
			setEnclaveWaitTimedOut(false);
			return;
		}

		let elapsed = 0;
		const id = window.setInterval(() => {
			elapsed += ENCLAVE_POLL_MS;
			if (elapsed > ENCLAVE_POLL_TIMEOUT_MS) {
				window.clearInterval(id);
				setEnclaveWaitTimedOut(true);
				return;
			}
			dispatch(fetchFleetKeys());
		}, ENCLAVE_POLL_MS);

		return () => window.clearInterval(id);
	}, [dispatch, isWaitingForEnclave]);

	useEffect(() => {
		if (fleetStatus === 'loading') {
			dispatch(setVerifying());
			return;
		}
		if (fleetStatus === 'cold') {
			// Deliberately not setVerificationFailed: there is no failed attestation
			// here, only an absent one. Marking it failed would leave the user on a
			// dead end, when submitting is exactly what brings an enclave up.
			dispatch(resetAttestation());
			return;
		}
		if (fleetStatus === 'verified') {
			const first = verifiedTees[0];
			dispatch(
				setVerified({
					issuer: attestationIssuer,
					// The fleet's tokens expire independently; the soonest one bounds
					// how long this attestation result can be relied on.
					exp: verifiedTees.reduce(
						(soonest, tee) => Math.min(soonest, tee.jwtExp),
						first?.jwtExp ?? 0
					),
					iat: Math.floor(Date.now() / 1000),
					claims: {},
				})
			);
			return;
		}
		if (fleetStatus === 'failed' && fleetError) {
			dispatch(setVerificationFailed(fleetError));
		}
	}, [dispatch, fleetStatus, fleetError, verifiedTees, attestationIssuer]);

	useEffect(() => {
		if (isVerified) {
			onVerificationSuccess?.();
		}
	}, [isVerified, onVerificationSuccess]);

	/**
	 * Ask the middleware to bring an enclave up.
	 *
	 * The same call the warm-up heartbeat makes, exposed manually because this
	 * screen is now a hard gate: if the automatic warm-up did not fire, or the
	 * enclave was deallocated again while the user was elsewhere, this is the only
	 * way forward from here.
	 */
	const handleRequestEnclave = async () => {
		setRequestingEnclave(true);
		try {
			const result = await warmFleetApi(1);
			const started = (result?.warming?.length ?? 0) + (result?.already_running?.length ?? 0);
			dispatch(setWarmState(started > 0 ? 'requested' : 'unsupported'));
			setEnclaveWaitTimedOut(false);
			dispatch(fetchFleetKeys());
		} finally {
			setRequestingEnclave(false);
		}
	};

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
						{isWaitingForFleet || (isWaitingForEnclave && !enclaveWaitTimedOut) ? (
							<CircularProgress size={48} />
						) : (
							renderStatusIcon(attestationStatus)
						)}
					</Box>
					<Typography 
						variant="h5" 
						color={isWaitingForFleet ? 'info.main' : `${statusConfig.color}.main`} 
						className="attestation-status__status-text"
					>
						{isWaitingForFleet
							? 'Attesting the fleet…'
							: isWaitingForEnclave && !enclaveWaitTimedOut
							? 'Waiting for an enclave…'
							: statusConfig.text}
					</Typography>
					<Chip
						label={
							isWaitingForFleet || (isWaitingForEnclave && !enclaveWaitTimedOut)
								? 'WAITING'
								: attestationStatus.toUpperCase()
						}
						color={
							isWaitingForFleet || (isWaitingForEnclave && !enclaveWaitTimedOut)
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
					</Alert>
				)}

				{isWaitingForEnclave && !enclaveWaitTimedOut && (
					<Alert severity="info" className="attestation-status__info-alert">
						<Box display="flex" alignItems="center" gap={1}>
							<CircularProgress size={16} />
							<Typography variant="body2" fontWeight="medium">
								Starting an enclave for your job…
							</Typography>
						</Box>
						<Typography variant="body2" sx={{ mt: 1 }}>
							One was requested when you selected your data. A confidential VM takes
							a couple of minutes to boot and attest — this page checks every few
							seconds and will verify it automatically. You can carry on and submit
							at any time.
						</Typography>
					</Alert>
				)}

				{isWaitingForEnclave && enclaveWaitTimedOut && (
					<Alert severity="warning" className="attestation-status__info-alert">
						<Typography variant="body2" fontWeight="medium">
							The enclave is taking longer than expected
						</Typography>
						<Typography variant="body2" sx={{ mt: 1 }}>
							It may still be starting. Retry below to ask for one again, or go back
							and try later — you cannot continue until an enclave has been attested.
						</Typography>
					</Alert>
				)}

				{isColdFleet && warmState !== 'requested' && (
					<Alert severity="warning" className="attestation-status__info-alert">
						<Typography variant="body2" fontWeight="medium">
							No enclave is running yet
						</Typography>
						<Typography variant="body2" sx={{ mt: 1 }}>
							Enclaves are deallocated while idle, and a powered-down enclave has no
							attestation token to verify. One has to be started and attested before
							you can continue — nothing is encrypted to an enclave whose identity has
							not been checked.
						</Typography>
					</Alert>
				)}

				{isColdFleet && (
					<Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
						<CustomButton onClick={handleRequestEnclave} disabled={requestingEnclave}>
							{requestingEnclave ? 'Requesting…' : 'Start an enclave'}
						</CustomButton>
					</Box>
				)}

				{/* Which enclaves attested, not one enclave's details. A partial fleet
				    still runs — the job is simply wrapped for fewer enclaves — but the
				    operator should see that some were rejected and why. */}
				{fleetStatus === 'verified' && (
					<Alert
						severity={rejectedTees.length > 0 ? 'warning' : 'success'}
						className="attestation-status__info-alert"
					>
						<Typography variant="body2" fontWeight="medium">
							{verifiedTees.length} of {fleetTotal}{' '}
							{fleetTotal === 1 ? 'enclave' : 'enclaves'} attested
						</Typography>
						{rejectedTees.length > 0 && (
							<Box sx={{ mt: 1 }}>
								{rejectedTees.map((tee) => (
									<Typography key={tee.teeId} variant="body2" color="text.secondary">
										{tee.teeId}: {tee.reason}
									</Typography>
								))}
							</Box>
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

				{isWaitingForFleet && (
					<Alert severity="info" className="attestation-status__info-alert">
						<Box display="flex" alignItems="center" gap={1}>
							<CircularProgress size={16} />
							<Typography variant="body2">
								Fetching the fleet's attestation tokens and verifying each one…
							</Typography>
						</Box>
					</Alert>
				)}

				{attestationStatus === 'idle' && !isWaitingForFleet && (
					<Alert severity="info" className="attestation-status__info-alert">
						<Typography variant="body2">
							Verification will begin automatically…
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

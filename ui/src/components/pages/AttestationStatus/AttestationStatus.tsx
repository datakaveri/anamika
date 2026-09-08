import { useEffect, useContext, useMemo, useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { FormValuesContext } from '@/components/pages';
import { incrementByAmount, decrement } from '@/store/counter/counterSlice';
import {
	Box,
	Paper,
	Typography,
	Alert,
	CircularProgress,
	Divider,
	Tooltip,
	IconButton,
	Collapse,
} from '@mui/material';
import ErrorIcon from '@mui/icons-material/Error';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import RefreshIcon from '@mui/icons-material/Refresh';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import InfoIcon from '@mui/icons-material/Info';
import CustomButton from '@/components/ReusableComponents/CustomButton/CustomButton';
import SecureDataLink from '@/components/ReusableComponents/SecureDataLink/SecureDataLink';
import { RootState, AppDispatch } from '@/store/store';
import {
	setVerifying,
	setVerified,
	setVerificationFailed,
} from '@/store/attestationStatus/attestationStatusSlice';
import { fetchAttestation } from '@/store/fleet/fleetSlice';
import './AttestationStatus.scss';
import { formatTimestamp } from '@/utils/formatTimestamp';
import { buildAttestationEvidence, type EvidenceRow } from '@/utils/attestationEvidence';

interface AttestationStatusProps {
	onVerificationSuccess?: () => void;
}

/**
 * One row of attestation evidence.
 *
 * Long hex values are truncated in `buildAttestationEvidence` but the full value
 * is copyable — a fingerprint the reader cannot copy is a fingerprint they
 * cannot check against anything.
 */
/**
 * Plain-language explanation for each evidence field, shown in the row's info
 * icon. Keyed by the row label from buildAttestationEvidence (attestationEvidence.ts),
 * with a couple of aliases so a later rename of a label still resolves.
 *
 * Written for a non-specialist reader deciding whether to trust the environment
 * with their data — draft copy, refine as needed.
 */
const EVIDENCE_INFO: Record<string, string> = {
	'Your data is encrypted to':
		"The public key of this verified secure environment, taken from inside its signed attestation. Your dataset is encrypted so that only the machine that proves it holds the matching private key can open it — and that private key never leaves the sealed hardware.",
	Hardware:
		"The confidential-computing technology that produced this attestation. It keeps the machine's memory encrypted while it runs, so the host and the cloud operator cannot read what happens inside.",
	'Confidential Compute type':
		"The confidential-computing technology that produced this attestation. It keeps the machine's memory encrypted while it runs, so the host and the cloud operator cannot read what happens inside.",
	Compliance:
		"Confirms the environment meets the cloud's confidential-computing baseline. The configuration checks the platform runs before it will vouch for the machine.",
	Debuggable:
		"Whether a debugger can be attached to the running environment. 'No' is what you want: a debuggable environment could be inspected by its host, which would defeat the whole point of confidential computing.",
	'Secure boot':
		"Whether the machine booted a verified, untampered chain of firmware and operating system. When it is enabled, only signed boot components were allowed to run.",
	Migration:
		"Whether the platform is allowed to move this virtual machine to other hardware while it runs. 'Not allowed' is preferred — a migratable VM widens what the host could do to it.",
	'Launch measurement':
		"A cryptographic hash of exactly what was loaded into the environment when it started. Comparing it against a known-good reference value is what proves which code is actually running inside the vault.",
	'Guest OS':
		"The operating system image reported by the attested environment.",
	'Attested by':
		"The attestation service that signed this report. Its signature is checked against that service's published keys, so the evidence can be trusted to have come from it and not been forged.",
	'Issued at':
		"When this attestation report was produced. A fresh report is minted for each session, so an old one cannot be captured and replayed later.",
	'Expires at':
		"When this attestation report stops being valid. After this time a new report has to be produced before the environment is trusted again.",
};

const EvidenceInfo = ({ text }: { text?: string }) => (
	<Tooltip placement="top-end" arrow title={text || ''} disableHoverListener={!text}>
		<IconButton size="small" className="infoIconButton">
			<InfoIcon fontSize="small" />
		</IconButton>
	</Tooltip>
);

const EvidenceLine = ({ row }: { row: EvidenceRow }) => {
	const [copied, setCopied] = useState(false);

	const copy = () => {
		navigator.clipboard?.writeText(row.value).then(
			() => {
				setCopied(true);
				setTimeout(() => setCopied(false), 1500);
			},
			() => undefined
		);
	};

	return (
		<Box className="attestation-evidence__row">
			<Tooltip title={row.hint || ''} placement="top-start" arrow disableHoverListener={!row.hint}>
				<Typography
					variant="body2"
					className="attestation-evidence__label"
					sx={{ borderBottom: row.hint ? '1px dotted rgba(0,0,0,0.3)' : 'none' }}
				>
					{row.label}
				</Typography>
			</Tooltip>
			<Box className="attestation-evidence__value-wrap">
				<Typography
					variant="body2"
					className={row.mono ? 'attestation-evidence__value--mono' : 'attestation-evidence__value'}
					color={row.warn ? 'error.main' : 'text.primary'}
					fontWeight={row.warn ? 600 : 500}
				>
					{row.value}
				</Typography>
				{row.mono && (
					<Tooltip title={copied ? 'Copied' : 'Copy full value'} arrow>
						<IconButton size="small" onClick={copy} aria-label={`Copy ${row.label}`}>
							<ContentCopyIcon sx={{ fontSize: 14 }} />
						</IconButton>
					</Tooltip>
				)}
			</Box>
			<Box className="attestation-evidence__info">
				<EvidenceInfo text={EVIDENCE_INFO[row.label]} />
			</Box>
		</Box>
	);
};

export const AttestationStatus = ({ onVerificationSuccess }: AttestationStatusProps) => {
	const dispatch = useDispatch<AppDispatch>();
	const values = useContext(FormValuesContext);
	const isDPFlow = values?.operations?.includes('dp');
	const [showRaw, setShowRaw] = useState(false);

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

	// Claims come from the attestation slice rather than straight off
	// `fleet.middleware`, because two paths populate it: the real
	// `fetchAttestation`, and the local-dev stub in useDevAttestation, which
	// dispatches `setVerified` with synthetic claims and never fills
	// `fleet.middleware` at all. Reading the slice means this panel renders on
	// both, instead of going blank on a laptop for a reason nobody would guess.
	const claims = verificationDetails?.claims ?? middleware?.claims ?? null;

	const evidence = useMemo(
		() =>
			claims
				? buildAttestationEvidence(claims as Record<string, any>, {
						fingerprint: middleware?.fingerprint ?? null,
						codeIdentityVerified: middleware?.codeIdentityVerified ?? false,
				  })
				: null,
		[claims, middleware]
	);

	useEffect(() => {
		if (fleetStatus === 'idle') {
			dispatch(fetchAttestation());
		}
	}, [dispatch, fleetStatus]);

	// The verification itself lives in fetchAttestation: signature against the
	// pinned MAA issuer, hardware policy, and the check that the advertised key
	// matches the one inside the token. This mirrors the outcome into the
	// attestation slice that the rest of the flow reads.
	//
	// The values below come from the verified token. They used to be the
	// configured issuer URL, `Date.now()` and an empty claims object — so the
	// page reported an "Issued At" that was simply the moment it rendered.
	useEffect(() => {
		if (fleetStatus === 'loading') {
			dispatch(setVerifying());
			return;
		}
		if (fleetStatus === 'verified' && middleware) {
			dispatch(
				setVerified({
					issuer: middleware.issuer,
					exp: middleware.jwtExp,
					iat: middleware.issuedAt,
					claims: middleware.claims as Record<string, any>,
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
					<Typography variant="h4" component="h1" className="attestation-status__title">
						Verify Secure Environment
					</Typography>
				</Box>

				<Divider className="attestation-status__divider" />

				{isVerifying && (
					<Alert severity="info" className="attestation-status__info-alert">
						<Box display="flex" alignItems="center" gap={1.5}>
							<CircularProgress size={18} />
							<Typography variant="body2">
								Fetching the attestation token and verifying its signature…
							</Typography>
						</Box>
					</Alert>
				)}

				{attestationError && (
					<Alert severity="error" icon={<ErrorIcon />} className="attestation-status__error-alert">
						<Typography variant="body1" fontWeight="bold">
							Verification failed
						</Typography>
						<Typography variant="body2">{attestationError}</Typography>
						<Typography variant="body2" sx={{ mt: 1 }}>
							Nothing will be uploaded until this succeeds. If the middleware was just
							deployed it may still be re-keying — retry in a moment.
						</Typography>
						<Box sx={{ mt: 2 }}>
							<CustomButton startIcon={<RefreshIcon />} onClick={() => dispatch(fetchAttestation())}>
								Retry verification
							</CustomButton>
						</Box>
					</Alert>
				)}

				{isVerified && evidence && (
					<>
						<Box className="attestation-evidence__grid">
							{evidence.rows.map((row) => (
								<EvidenceLine key={row.label} row={row} />
							))}
							<Box className="attestation-evidence__row">
								<Typography variant="body2" className="attestation-evidence__label">
									Issued at
								</Typography>
								<Typography variant="body2" className="attestation-evidence__value" fontWeight={500}>
									{formatTimestamp(verificationDetails?.issuedAt ?? null)}
								</Typography>
								<Box className="attestation-evidence__info">
									<EvidenceInfo text={EVIDENCE_INFO['Issued at']} />
								</Box>
							</Box>
							<Box className="attestation-evidence__row">
								<Typography variant="body2" className="attestation-evidence__label">
									Expires at
								</Typography>
								<Typography variant="body2" className="attestation-evidence__value" fontWeight={500}>
									{formatTimestamp(verificationDetails?.expiration ?? null)}
								</Typography>
								<Box className="attestation-evidence__info">
									<EvidenceInfo text={EVIDENCE_INFO['Expires at']} />
								</Box>
							</Box>
						</Box>

						<Box className="attestation-evidence__raw-toggle">
							<CustomButton
								endIcon={
									<ExpandMoreIcon
										sx={{ transform: showRaw ? 'rotate(180deg)' : 'none', transition: '0.2s' }}
									/>
								}
								onClick={() => setShowRaw((v) => !v)}
							>
								{showRaw ? 'Hide raw claims' : 'View raw claims'}
							</CustomButton>
						</Box>
						<Collapse in={showRaw}>
							<Box component="pre" className="attestation-evidence__raw">
								{JSON.stringify(claims ?? {}, null, 2)}
							</Box>
						</Collapse>
					</>
				)}

				{/*
				  * Sits above the nav buttons rather than inside the verified
				  * branch: someone stuck on a failed attestation is exactly the
				  * reader most likely to want to know what is being verified
				  * and why it gates the upload.
				  */}
				<SecureDataLink sx={{ mt: 3 }} note="Opens here — close it and carry on from this step." />

				<Box sx={{ mt: 2, display: 'flex', justifyContent: 'center', gap: 2 }}>
					<CustomButton startIcon={<ArrowBackIcon />} onClick={handlePrevious}>
						Previous
					</CustomButton>
					{canProceed && (
						<CustomButton endIcon={<ArrowForwardIcon />} onClick={handleProceed} color="#009e5f">
							Proceed to Encryption
						</CustomButton>
					)}
				</Box>
			</Paper>
		</Box>
	);
};

export default AttestationStatus;

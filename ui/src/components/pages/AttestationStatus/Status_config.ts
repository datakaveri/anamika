import { AttestationStatus as AttestationStatusType } from '@/store/attestationStatus/attestationStatusSlice';

export const STATUS_CONFIG: Record<AttestationStatusType, { color: 'success' | 'error' | 'info' | 'default'; text: string }> = {
	verified: {
		color: 'success',
		text: 'Attestation Verified',
	},
	failed: {
		color: 'error',
		text: 'Attestation Failed',
	},
	verifying: {
		color: 'info',
		text: 'Verifying Attestation...',
	},
	idle: {
		color: 'default',
		text: 'Waiting for Verification',
	},
};
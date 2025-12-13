import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '@/store/store';
import { extractPublicKeyFromJwtClaims } from '@/utils/cryptoUtils';
import { setTeePublicKey, clearTeePublicKey, setKeyExtractionError } from '@/store/encryption/encryptionSlice';

export const useTeePublicKey = () => {
	const dispatch = useDispatch<AppDispatch>();
	const attestationState = useSelector((state: RootState) => state.attestationStatus);
	const isAttestationVerified = attestationState.status === 'verified';

	useEffect(() => {
		if (isAttestationVerified && attestationState.verificationDetails?.claims) {
			try {
				const extractedKey = extractPublicKeyFromJwtClaims(attestationState.verificationDetails.claims);
				dispatch(setTeePublicKey(extractedKey));
			} catch (err) {
				const errorMessage = err instanceof Error ? err.message : 'Failed to extract public key';
				dispatch(setKeyExtractionError(errorMessage));
			}
		} else if (!isAttestationVerified) {
			dispatch(clearTeePublicKey());
		}
	}, [isAttestationVerified, attestationState.verificationDetails?.claims, dispatch]);
};


import { createSlice, PayloadAction } from '@reduxjs/toolkit';

export type AttestationStatus = 'idle' | 'verifying' | 'verified' | 'failed';

export interface AttestationStatusState {
  status: AttestationStatus;
  error: string | null;
  verificationDetails: {
    issuer: string | null;
    expiration: number | null;
    issuedAt: number | null;
    claims: Record<string, any> | null;
  } | null;
}

const initialState: AttestationStatusState = {
  status: 'idle',
  error: null,
  verificationDetails: null,
};

export const attestationStatusSlice = createSlice({
  name: 'attestationStatus',
  initialState,
  reducers: {
    setVerifying(state) {
      state.status = 'verifying';
      state.error = null;
      state.verificationDetails = null;
    },
    setVerified(state, action: PayloadAction<{
      issuer: string;
      exp: number;
      iat: number;
      claims: Record<string, any>;
    }>) {
      state.status = 'verified';
      state.error = null;
      state.verificationDetails = {
        issuer: action.payload.issuer,
        expiration: action.payload.exp,
        issuedAt: action.payload.iat,
        claims: action.payload.claims,
      };
    },
    setVerificationFailed(state, action: PayloadAction<string>) {
      state.status = 'failed';
      state.error = action.payload;
      state.verificationDetails = null;
    },
    resetAttestation(state) {
      state.status = 'idle';
      state.error = null;
      state.verificationDetails = null;
    },
    clearAttestationError(state) {
      state.error = null;
    },
  },
});

export const { 
  setVerifying, 
  setVerified, 
  setVerificationFailed, 
  resetAttestation, 
  clearAttestationError 
} = attestationStatusSlice.actions;
export default attestationStatusSlice.reducer;


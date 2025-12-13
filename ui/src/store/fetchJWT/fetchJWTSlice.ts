import { createSlice, PayloadAction, createAsyncThunk } from '@reduxjs/toolkit';
import { getJwtFromTeeApi, JwtFetchResult } from './thunks/fetchJWTThunk';

export interface JwtState {
  token: string | null;
  status: 'idle' | 'loading' | 'succeeded' | 'failed' | 'waiting';
  error: string | null;
  waitingMessage: string | null;
}

const initialState: JwtState = {
  token: null,
  status: 'idle',
  error: null,
  waitingMessage: null,
};

export const fetchJwtFromTee: any = createAsyncThunk(
	'fetchJwtFromTee',
	async (): Promise<JwtFetchResult> => {
		const response = await getJwtFromTeeApi();
		return response;
	}
);

export const jwtSlice = createSlice({
  name: 'jwt',
  initialState,
  reducers: {
    clearJwt(state) {
      state.token = null;
      state.status = 'idle';
      state.error = null;
      state.waitingMessage = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchJwtFromTee.pending, (state) => {
        state.status = 'loading';
        state.error = null;
        state.waitingMessage = null;
      })
      .addCase(fetchJwtFromTee.fulfilled, (state, action: PayloadAction<JwtFetchResult>) => {
        if (action.payload.isReady && action.payload.jwt) {
          state.status = 'succeeded';
          state.token = action.payload.jwt;
          state.error = null;
          state.waitingMessage = null;
        } else {
          state.status = 'waiting';
          state.token = null;
          state.error = null;
          state.waitingMessage = action.payload.message || 'JWT token not available yet';
        }
      })
      .addCase(fetchJwtFromTee.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.error.message || 'Failed to fetch JWT';
        state.waitingMessage = null;
      });
  },
});

export const { clearJwt } = jwtSlice.actions;
export default jwtSlice.reducer;

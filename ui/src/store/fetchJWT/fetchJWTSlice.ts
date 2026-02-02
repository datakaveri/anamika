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

const POLLING_INTERVAL_MS = 3000;

export const fetchJwtFromTee = createAsyncThunk<JwtFetchResult, void>(
	'fetchJwtFromTee',
	async (_, { signal, dispatch }): Promise<JwtFetchResult> => {
		const result = await getJwtFromTeeApi();
		
		if (result.isReady && result.jwt) {
			return result;
		}
		
		dispatch(setWaiting(result.message || null));
		
		return new Promise<JwtFetchResult>((resolve, reject) => {
			if (signal.aborted) {
				reject(new Error('JWT fetch aborted'));
				return;
			}
			
			const pollInterval = setInterval(async () => {
				if (signal.aborted) {
					clearInterval(pollInterval);
					reject(new Error('JWT fetch aborted'));
					return;
				}
				
				try {
					const pollResult = await getJwtFromTeeApi();
					
					if (pollResult.isReady && pollResult.jwt) {
						clearInterval(pollInterval);
						resolve(pollResult);
					}
				} catch (error) {
					clearInterval(pollInterval);
					reject(error);
				}
			}, POLLING_INTERVAL_MS);
			
			signal.addEventListener('abort', () => {
				clearInterval(pollInterval);
				reject(new Error('JWT fetch aborted'));
			});
		});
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
    setWaiting(state, action: PayloadAction<string | null>) {
      state.status = 'waiting';
      state.token = null;
      state.error = null;
      state.waitingMessage = action.payload;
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

export const { clearJwt, setWaiting } = jwtSlice.actions;
export default jwtSlice.reducer;

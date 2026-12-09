import { createSlice, PayloadAction, createAsyncThunk } from '@reduxjs/toolkit';
import { fetchFreshJwtApi } from './thunks/fetchFreshJwtThunk';
import { extractJwtClaims } from '@/utils/jwtUtils';

export interface JwtEntry {
	id: string;
	token: string;
	source: 'attestation' | 'fresh';
	timestamp: number;
	expiration?: number;
	issuer?: string;
	claims?: Record<string, any>;
	title?: string;
}

export interface JwtManagementState {
	jwtList: JwtEntry[];
	loading: 'idle' | 'pending' | 'succeeded' | 'failed';
	error: string | null;
}

const initialState: JwtManagementState = {
	jwtList: [],
	loading: 'idle',
	error: null,
};

const generateJwtId = (): string => `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

const createJwtEntry = (
	token: string,
	source: 'attestation' | 'fresh',
	title?: string
): JwtEntry => {
	let expiration: number | undefined;
	let issuer: string | undefined;
	let claims: Record<string, any> | undefined;

	try {
		const extracted = extractJwtClaims(token);
		expiration = extracted.expiration;
		issuer = extracted.issuer;
		claims = extracted.claims;
	} catch (error) {
		console.warn('Failed to parse JWT claims:', error);
	}

	return {
		id: generateJwtId(),
		token,
		source,
		timestamp: Date.now(),
		expiration,
		issuer,
		claims,
		title,
	};
};

export const fetchFreshJwt = createAsyncThunk(
	'jwtManagement/fetchFreshJwt',
	async (_, { rejectWithValue }) => {
		try {
			return await fetchFreshJwtApi();
		} catch (error: any) {
			return rejectWithValue(error.message || 'Failed to fetch fresh JWT');
		}
	}
);

export const jwtManagementSlice = createSlice({
	name: 'jwtManagement',
	initialState,
	reducers: {
		addJwt: (state, action: PayloadAction<{
			token: string;
			source: 'attestation' | 'fresh';
			title?: string;
		}>) => {
			state.jwtList.push(createJwtEntry(
				action.payload.token,
				action.payload.source,
				action.payload.title
			));
		},
		removeJwt: (state, action: PayloadAction<string>) => {
			state.jwtList = state.jwtList.filter(jwt => jwt.id !== action.payload);
		},
		clearAllJwts: (state) => {
			state.jwtList = [];
			state.error = null;
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchFreshJwt.pending, (state) => {
				state.loading = 'pending';
				state.error = null;
			})
			.addCase(fetchFreshJwt.fulfilled, (state, action) => {
				state.loading = 'succeeded';
				state.error = null;
				state.jwtList.push(createJwtEntry(
					action.payload.jwt,
					'fresh',
					action.payload.title
				));
			})
			.addCase(fetchFreshJwt.rejected, (state, action) => {
				state.loading = 'failed';
				state.error = action.payload as string || 'Failed to fetch fresh JWT';
			});
	},
});

export const { addJwt, removeJwt, clearAllJwts } = jwtManagementSlice.actions;
export default jwtManagementSlice.reducer;

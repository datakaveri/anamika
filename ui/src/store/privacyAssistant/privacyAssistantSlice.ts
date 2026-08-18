import { createAsyncThunk, createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../store";
import { selectAccessToken } from "@/store/auth/authSlice";
import { decodeJwtPayload } from "@/utils/authStorage";
import { scanCsvApi, scanUrlApi } from "./thunks/scanThunk";
import { suggestPrivacyApi } from "./thunks/suggestThunk";
import { privacyChatApi } from "./thunks/chatThunk";
import {
	AssistantPhase,
	CategoricalHierarchy,
	ChatMessage,
	ChatUpdate,
	Override,
	Phase1Result,
	Phase2Result,
} from "@/types/privacyAssistantTypes";
import { buildHierarchyApi } from "./thunks/buildHierarchyThunk";

export const PA_STORAGE_KEY = "pa_session_v1";

export interface SavedLocalDataset {
	fileName: string;
	datasetName: string;
	rowCount: number;
	columnCount: number;
	previewRows: Record<string, unknown>[];
}

export interface SavedSession {
	assistantPhase: AssistantPhase;
	sessionId: string | null;
	filename: string | null;
	blobUrl: string | null;
	phase1Result: Phase1Result | null;
	phase2Result: Phase2Result | null;
	confirmedIdentifiers: string[];
	overrides: Override[];
	chatHistory: ChatMessage[];
	chatFollowups: string[];
	hierarchies?: CategoricalHierarchy[];
	// Preview rows + metadata of the dataset the scan ran on, so masking sample
	// values and technique previews still render after a session restore
	localDataset?: SavedLocalDataset | null;
	savedAt: number;
}

export const loadPersistedSession = (): SavedSession | null => {
	try {
		const raw = localStorage.getItem(PA_STORAGE_KEY);
		return raw ? (JSON.parse(raw) as SavedSession) : null;
	} catch {
		return null;
	}
};

export const persistSession = (
	state: PrivacyAssistantState,
	localDataset?: SavedLocalDataset | null,
): void => {
	if (state.assistantPhase === "idle") return;
	try {
		const session: SavedSession = {
			assistantPhase: state.assistantPhase,
			sessionId: state.sessionId,
			filename: state.filename,
			blobUrl: state.blobUrl,
			phase1Result: state.phase1Result,
			phase2Result: state.phase2Result,
			confirmedIdentifiers: state.confirmedIdentifiers,
			overrides: state.overrides,
			chatHistory: state.chatHistory,
			chatFollowups: state.chatFollowups,
			hierarchies: state.hierarchies,
			localDataset: localDataset ?? undefined,
			savedAt: Date.now(),
		};
		localStorage.setItem(PA_STORAGE_KEY, JSON.stringify(session));
	} catch {}
};

export const clearPersistedSession = (): void => {
	try { localStorage.removeItem(PA_STORAGE_KEY); } catch {}
};

interface PrivacyAssistantState {
	assistantPhase: AssistantPhase;
	sessionId: string | null;
	filename: string | null;
	blobUrl: string | null;
	phase1Result: Phase1Result | null;
	phase2Result: Phase2Result | null;
	confirmedIdentifiers: string[];
	overrides: Override[];
	// Overrides applied via chat during THIS browser session only (never restored from
	// localStorage) — the KAnonymization form-sync effect consumes these so that
	// session-restored overrides don't silently mutate the form.
	liveOverrides: ChatUpdate[];
	chatHistory: ChatMessage[];
	chatFollowups: string[];
	pendingUpdates: ChatUpdate[] | null;
	hierarchies: CategoricalHierarchy[];
	hierarchyRefining: string[];
	allHierarchiesLoading: boolean;
	loading: "idle" | "pending" | "succeeded" | "failed";
	chatLoading: boolean;
	error: string | undefined;
	autoOpenModal: boolean;
}

const initialState: PrivacyAssistantState = {
	assistantPhase: "idle",
	sessionId: null,
	filename: null,
	blobUrl: null,
	phase1Result: null,
	phase2Result: null,
	confirmedIdentifiers: [],
	overrides: [],
	liveOverrides: [],
	chatHistory: [],
	chatFollowups: [],
	pendingUpdates: null,
	hierarchies: [],
	hierarchyRefining: [],
	allHierarchiesLoading: false,
	loading: "idle",
	autoOpenModal: false,
	chatLoading: false,
	error: undefined,
};

export const runScan = createAsyncThunk(
	"privacyAssistant/runScan",
	async (file: File) => {
		const result = await scanCsvApi(file);
		return { result, filename: file.name };
	}
);

export const runScanFromUrl = createAsyncThunk(
	"privacyAssistant/runScanFromUrl",
	async ({ url, name }: { url: string; name: string }) => {
		const result = await scanUrlApi(url);
		return { result, filename: name, blobUrl: url };
	}
);

export const runSuggest = createAsyncThunk(
	"privacyAssistant/runSuggest",
	async ({ sessionId, confirmedIdentifiers }: { sessionId: string; confirmedIdentifiers: string[] }) => {
		return await suggestPrivacyApi(sessionId, confirmedIdentifiers);
	}
);

export const runBuildHierarchy = createAsyncThunk(
	"privacyAssistant/runBuildHierarchy",
	async ({ column, values }: { column: string; values: string[] }, { getState }) => {
		const sessionId = (getState() as RootState).privacyAssistant.sessionId;
		return await buildHierarchyApi([{ column, values }], sessionId);
	}
);

export const runBuildAllHierarchies = createAsyncThunk(
	"privacyAssistant/runBuildAllHierarchies",
	async (columns: import("./thunks/buildHierarchyThunk").BuildHierarchyColumn[], { getState }) => {
		const sessionId = (getState() as RootState).privacyAssistant.sessionId;
		return await buildHierarchyApi(columns, sessionId);
	}
);

export const runChat = createAsyncThunk(
	"privacyAssistant/runChat",
	async ({ sessionId, message }: { sessionId: string; message: string }, { getState }) => {
		const state = getState() as RootState;
		const blobUrl = state.privacyAssistant.blobUrl ?? undefined;
		const token = selectAccessToken(state);
		let username: string | undefined;
		if (token) {
			const payload = decodeJwtPayload(token);
			username = payload?.sub || payload?.email || undefined;
		}
		return await privacyChatApi(sessionId, message, blobUrl, username);
	}
);

export const privacyAssistantSlice = createSlice({
	name: "privacyAssistant",
	initialState,
	reducers: {
		toggleIdentifier(state, action: PayloadAction<string>) {
			const col = action.payload;
			if (state.confirmedIdentifiers.includes(col)) {
				state.confirmedIdentifiers = state.confirmedIdentifiers.filter((c) => c !== col);
			} else {
				state.confirmedIdentifiers = [...state.confirmedIdentifiers, col];
			}
		},
		addChatMessage(state, action: PayloadAction<ChatMessage>) {
			state.chatHistory.push(action.payload);
		},
		applyUpdate(state, action: PayloadAction<ChatUpdate>) {
			const update = action.payload;
			const existing = state.overrides.find((o) => o.column === update.column);
			if (existing) {
				existing.new_action = update.new_action;
				existing.reason = update.reason;
			} else {
				// Derive original_action from phase2Result so the override log is accurate
				let originalAction = "unknown";
				const p2 = state.phase2Result;
				if (p2) {
					if (p2.suppress.includes(update.column)) originalAction = "suppress";
					else if (p2.hashing_with_salt.includes(update.column)) originalAction = "hashing_with_salt";
					else if (p2.encrypt.some((e) => Object.keys(e).includes(update.column))) originalAction = "encrypt";
					else if (p2.masking.some((m) => m.column === update.column)) originalAction = "masking";
					else if (p2.tokenization.some((t) => t.column === update.column)) originalAction = "tokenization";
					else if (p2.charcloak.includes(update.column)) originalAction = "charcloak";
					else if (p2.quasi_identifiers.categorical.some((q) => q.column === update.column)) originalAction = "quasi_categorical";
					else if (p2.quasi_identifiers.numerical.some((q) => q.column === update.column)) originalAction = "quasi_numerical";
					else if (p2.sensitive.includes(update.column)) originalAction = "sensitive";
				}
				state.overrides.push({
					column: update.column,
					original_action: originalAction,
					new_action: update.new_action,
					reason: update.reason,
				});
			}
			state.liveOverrides.push({ ...update });
			state.pendingUpdates = null;
		},
		dismissUpdates(state) {
			state.pendingUpdates = null;
		},
		updateHierarchy(state, action: PayloadAction<CategoricalHierarchy>) {
			const idx = state.hierarchies.findIndex((h) => h.column === action.payload.column);
			if (idx >= 0) {
				state.hierarchies[idx] = action.payload;
			} else {
				state.hierarchies.push(action.payload);
			}
		},
		requestAutoOpen(state) {
			state.autoOpenModal = true;
		},
		clearAutoOpen(state) {
			state.autoOpenModal = false;
		},
		restoreSession(state, action: PayloadAction<SavedSession>) {
			const s = action.payload;
			state.liveOverrides = [];
			state.assistantPhase = s.assistantPhase === "scanning" || s.assistantPhase === "suggesting"
				? "idle"
				: s.assistantPhase;
			state.sessionId = s.sessionId;
			state.filename = s.filename;
			state.blobUrl = s.blobUrl ?? null;
			state.phase1Result = s.phase1Result;
			state.phase2Result = s.phase2Result;
			state.confirmedIdentifiers = s.confirmedIdentifiers;
			state.overrides = s.overrides;
			state.chatHistory = s.chatHistory;
			state.chatFollowups = s.chatFollowups;
			state.hierarchies = s.hierarchies ??
				Object.entries(s.phase2Result?.categorical_hierarchies ?? {}).map(([column, lattice]) => ({
					column,
					lattice,
					coverage: ("*" in lattice ? "partial" : "complete") as "partial" | "complete",
				}));
			state.loading = "succeeded";
			state.pendingUpdates = null;
			state.error = undefined;
		},
		resetAssistant() {
			clearPersistedSession();
			return initialState;
		},
	},
	extraReducers: (builder) => {
		builder
			.addCase(runScan.pending, (state) => {
				state.loading = "pending";
				state.assistantPhase = "scanning";
				state.error = undefined;
			})
			.addCase(runScan.fulfilled, (state, action) => {
				state.loading = "succeeded";
				state.assistantPhase = "phase1_review";
				state.phase1Result = action.payload.result;
				state.sessionId = action.payload.result.session_id;
				state.filename = action.payload.filename;
				state.confirmedIdentifiers = action.payload.result.individual_candidates
					.map((c) => c.column);
			})
			.addCase(runScan.rejected, (state, action) => {
				state.loading = "failed";
				state.assistantPhase = "idle";
				state.error = action.error.message;
			})
			.addCase(runScanFromUrl.pending, (state) => {
				state.loading = "pending";
				state.assistantPhase = "scanning";
				state.error = undefined;
			})
			.addCase(runScanFromUrl.fulfilled, (state, action) => {
				state.loading = "succeeded";
				state.assistantPhase = "phase1_review";
				state.phase1Result = action.payload.result;
				state.sessionId = action.payload.result.session_id;
				state.filename = action.payload.filename;
				state.blobUrl = action.payload.blobUrl ?? null;
				state.confirmedIdentifiers = action.payload.result.individual_candidates
					.map((c) => c.column);
			})
			.addCase(runScanFromUrl.rejected, (state, action) => {
				state.loading = "failed";
				state.assistantPhase = "idle";
				state.error = action.error.message;
			})
			.addCase(runSuggest.pending, (state) => {
				state.loading = "pending";
				state.assistantPhase = "suggesting";
				state.error = undefined;
			})
			.addCase(runSuggest.fulfilled, (state, action) => {
				state.loading = "succeeded";
				state.assistantPhase = "phase2_review";
				state.phase2Result = action.payload;
				// Hierarchies are built on-demand via /build-hierarchy, not returned by suggest
				state.hierarchies = [];
			})
			.addCase(runSuggest.rejected, (state, action) => {
				state.loading = "failed";
				state.assistantPhase = "phase1_review";
				state.error = action.error.message;
			})
			.addCase(runChat.pending, (state) => {
				state.chatLoading = true;
			})
			.addCase(runChat.fulfilled, (state, action) => {
				state.chatLoading = false;
				state.chatHistory.push({
					role: "assistant",
					content: action.payload.response || "I couldn't generate an explanation. Try asking in a different way.",
				});
				state.chatFollowups = action.payload.followups ?? [];
				if (action.payload.updates && action.payload.updates.length > 0) {
					state.pendingUpdates = action.payload.updates;
				}
			})
			.addCase(runChat.rejected, (state) => {
				state.chatLoading = false;
				state.chatHistory.push({
					role: "assistant",
					content: "I couldn't generate an explanation. Try asking in a different way.",
				});
				state.chatFollowups = [];
			})
			.addCase(runBuildHierarchy.pending, (state, action) => {
				state.hierarchyRefining = [...state.hierarchyRefining, action.meta.arg.column];
			})
			.addCase(runBuildHierarchy.fulfilled, (state, action) => {
				state.hierarchyRefining = state.hierarchyRefining.filter((c) => c !== action.meta.arg.column);
				// buildHierarchyApi returns CategoricalHierarchy[]; mark each as complete since
				// the middleware built it from the full value list we supplied.
				action.payload.forEach((h) => {
					const refined = { ...h, coverage: "complete" as const };
					const idx = state.hierarchies.findIndex((existing) => existing.column === h.column);
					if (idx >= 0) {
						state.hierarchies[idx] = refined;
					} else {
						state.hierarchies.push(refined);
					}
				});
			})
			.addCase(runBuildHierarchy.rejected, (state, action) => {
				state.hierarchyRefining = state.hierarchyRefining.filter((c) => c !== action.meta.arg.column);
			})
			.addCase(runBuildAllHierarchies.pending, (state) => {
				state.allHierarchiesLoading = true;
			})
			.addCase(runBuildAllHierarchies.fulfilled, (state, action) => {
				state.allHierarchiesLoading = false;
				state.hierarchies = action.payload;
			})
			.addCase(runBuildAllHierarchies.rejected, (state) => {
				state.allHierarchiesLoading = false;
			});
	},
});

export const {
	toggleIdentifier,
	addChatMessage,
	applyUpdate,
	dismissUpdates,
	updateHierarchy,
	requestAutoOpen,
	clearAutoOpen,
	restoreSession,
	resetAssistant,
} = privacyAssistantSlice.actions;

export const getAssistantPhase = (state: RootState) => state.privacyAssistant.assistantPhase;
export const getSessionId = (state: RootState) => state.privacyAssistant.sessionId;
export const getFilename = (state: RootState) => state.privacyAssistant.filename;
export const getBlobUrl  = (state: RootState) => state.privacyAssistant.blobUrl;
export const getPhase1Result = (state: RootState) => state.privacyAssistant.phase1Result;
export const getPhase2Result = (state: RootState) => state.privacyAssistant.phase2Result;
export const getConfirmedIdentifiers = (state: RootState) => state.privacyAssistant.confirmedIdentifiers;
export const getOverrides = (state: RootState) => state.privacyAssistant.overrides;
export const getLiveOverrides = (state: RootState) => state.privacyAssistant.liveOverrides;
export const getChatHistory = (state: RootState) => state.privacyAssistant.chatHistory;
export const getChatFollowups = (state: RootState) => state.privacyAssistant.chatFollowups;
export const getPendingUpdates = (state: RootState) => state.privacyAssistant.pendingUpdates;
export const getAssistantLoading = (state: RootState) => state.privacyAssistant.loading;
export const getChatLoading = (state: RootState) => state.privacyAssistant.chatLoading;
export const getAssistantError = (state: RootState) => state.privacyAssistant.error;
export const getAutoOpenModal = (state: RootState) => state.privacyAssistant.autoOpenModal;
export const getHierarchies = (state: RootState) => state.privacyAssistant.hierarchies;
export const getHierarchyRefining = (state: RootState) => state.privacyAssistant.hierarchyRefining;
export const getAllHierarchiesLoading = (state: RootState) => state.privacyAssistant.allHierarchiesLoading;

export default privacyAssistantSlice.reducer;

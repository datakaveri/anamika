import { decodeJwtPayload } from "@/utils/authStorage";
import { idbDelete, idbGet, idbGetAll, idbPut, idbSafe, STORE_PA_SESSIONS } from "@/utils/idb";
import type { SavedSession } from "./privacyAssistantSlice";

/**
 * Storage for Privacy Assistant scans, keyed by (user, dataset).
 *
 * Replaces a single `pa_session_v1` localStorage key that held one session for
 * the entire app. Three things were wrong with that:
 *
 *  - Scanning dataset B offered you dataset A's results to resume, because the
 *    banner only checked "is there a saved session", never "is it for THIS
 *    data". Accepting it applied A's column names to B's config.
 *  - On a shared browser, whoever scanned last owned the offer. A scan result
 *    carries column names and an LLM's risk assessment of someone's dataset;
 *    that should not survive a change of user.
 *  - Phase 1 + phase 2 + chat history + preview rows is not small, and several
 *    datasets' worth does not fit a 5 MB synchronous store.
 */

export interface StoredPaSession {
	/** `${userKey}::${datasetKey}` */
	id: string;
	userKey: string;
	datasetKey: string;
	/** What to call it in the resume banner. */
	datasetLabel: string;
	savedAt: number;
	session: SavedSession;
}

/** Sessions older than this are pruned on next access. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Most recent sessions kept per user; older ones are pruned. */
export const MAX_SESSIONS_PER_USER = 20;

/** Legacy single-session key, migrated once then removed. */
const LEGACY_KEY = "pa_session_v1";

/**
 * Who is this.
 *
 * `sub` before `email` because it is the stable identifier — an email can be
 * changed on the IdP and would orphan every session filed under the old one.
 * "anonymous" covers the dev bypass and any un-authenticated session; those
 * users share a bucket, which is correct for a browser nobody has signed into.
 */
export function userKeyFor(accessToken: string | null | undefined): string {
	if (!accessToken) return "anonymous";
	const payload = decodeJwtPayload(accessToken);
	return (payload?.sub as string) || (payload?.email as string) || "anonymous";
}

/**
 * Which dataset this is.
 *
 * A blob URL identifies a dataset exactly, so it wins when present. For a local
 * file, name + size + mtime is stable across re-selection of the same file and
 * differs for a re-exported one, which is what we want: a changed file should
 * not resume a scan of its previous contents. Deliberately NOT a content hash —
 * that means reading the whole file to answer "is there a saved scan", and the
 * failure mode of the cheap key (an edited file that kept its size and mtime) is
 * rare enough to trade for not doing that on every modal open.
 *
 * Returns null when nothing is loaded: no dataset means nothing to resume, which
 * is different from "no saved session for this dataset".
 */
export function datasetKeyFor(opts: {
	blobUrl?: string | null;
	file?: File | null;
	fileName?: string | null;
}): string | null {
	const blobUrl = opts.blobUrl?.trim();
	if (blobUrl) return `blob:${blobUrl}`;
	if (opts.file) {
		return `file:${opts.file.name}:${opts.file.size}:${opts.file.lastModified}`;
	}
	const name = opts.fileName?.trim();
	if (name) return `name:${name}`;
	return null;
}

const idFor = (userKey: string, datasetKey: string) => `${userKey}::${datasetKey}`;

/** The saved session for exactly this user and this dataset, if any. */
export async function loadSessionFor(
	userKey: string,
	datasetKey: string | null
): Promise<StoredPaSession | null> {
	if (!datasetKey) return null;
	const record = await idbSafe(
		() => idbGet<StoredPaSession>(STORE_PA_SESSIONS, idFor(userKey, datasetKey)),
		undefined
	);
	if (!record) return null;
	if (Date.now() - record.savedAt > SESSION_TTL_MS) {
		await idbSafe(() => idbDelete(STORE_PA_SESSIONS, record.id), undefined);
		return null;
	}
	return record;
}

export async function saveSessionFor(
	userKey: string,
	datasetKey: string | null,
	datasetLabel: string,
	session: SavedSession
): Promise<void> {
	if (!datasetKey) return;
	const record: StoredPaSession = {
		id: idFor(userKey, datasetKey),
		userKey,
		datasetKey,
		datasetLabel,
		savedAt: Date.now(),
		session,
	};
	await idbSafe(() => idbPut(STORE_PA_SESSIONS, record), undefined);
}

export async function deleteSessionFor(
	userKey: string,
	datasetKey: string | null
): Promise<void> {
	if (!datasetKey) return;
	await idbSafe(() => idbDelete(STORE_PA_SESSIONS, idFor(userKey, datasetKey)), undefined);
}

/**
 * Drop expired sessions, and the oldest beyond the per-user cap.
 *
 * Best-effort and fire-and-forget: this is housekeeping, and failing it must
 * never block a scan.
 */
export async function pruneSessions(userKey: string): Promise<void> {
	const all = await idbSafe(() => idbGetAll<StoredPaSession>(STORE_PA_SESSIONS), []);
	const now = Date.now();
	const doomed: string[] = [];

	const mine = all
		.filter((r) => r.userKey === userKey)
		.sort((a, b) => b.savedAt - a.savedAt);

	all.forEach((r) => {
		if (now - r.savedAt > SESSION_TTL_MS) doomed.push(r.id);
	});
	mine.slice(MAX_SESSIONS_PER_USER).forEach((r) => {
		if (!doomed.includes(r.id)) doomed.push(r.id);
	});

	for (const id of doomed) {
		await idbSafe(() => idbDelete(STORE_PA_SESSIONS, id), undefined);
	}
}

/**
 * Move the one legacy localStorage session into the store, if it belongs here.
 *
 * Only adopted when its own recorded dataset matches the one currently loaded —
 * the legacy key has no user and no reliable dataset identity, so adopting it
 * blindly would reintroduce exactly the cross-dataset bug this replaced. If it
 * does not match it is discarded rather than kept forever: it cannot be
 * attributed to anything, so nothing will ever ask for it.
 */
export async function migrateLegacySession(
	userKey: string,
	datasetKey: string | null,
	datasetLabel: string
): Promise<StoredPaSession | null> {
	let legacy: SavedSession | null = null;
	try {
		const raw = localStorage.getItem(LEGACY_KEY);
		if (!raw) return null;
		legacy = JSON.parse(raw) as SavedSession;
	} catch {
		try { localStorage.removeItem(LEGACY_KEY); } catch { /* nothing to do */ }
		return null;
	}

	try { localStorage.removeItem(LEGACY_KEY); } catch { /* nothing to do */ }
	if (!legacy || !datasetKey) return null;

	const legacyKey = datasetKeyFor({ blobUrl: legacy.blobUrl, fileName: legacy.filename });
	// A legacy file-based session has only a name, so compare on that alone when
	// that is all either side has.
	const matches =
		legacyKey === datasetKey ||
		(legacyKey?.startsWith("name:") &&
			datasetKey.startsWith("file:") &&
			datasetKey.startsWith(`file:${legacy.filename}:`));
	if (!matches) return null;

	await saveSessionFor(userKey, datasetKey, datasetLabel, legacy);
	return loadSessionFor(userKey, datasetKey);
}

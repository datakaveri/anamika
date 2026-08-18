/**
 * Minimal IndexedDB helper for direct-upload session state.
 *
 * IndexedDB rather than localStorage for two reasons:
 *   - It stores CryptoKey objects directly (structured clone). We keep the
 *     dataset and output keys NON-EXTRACTABLE, so they can decrypt but their
 *     raw bytes can never be read back by JavaScript — even by injected script.
 *   - The per-chunk digest list grows with file size and is written on every
 *     chunk; localStorage's synchronous string API is the wrong tool.
 */

const DB_NAME = "spider.directUpload";
const DB_VERSION = 1;

export const STORE_PENDING_UPLOADS = "pendingUploads";
export const STORE_OUTPUT_KEYS = "outputKeys";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
	if (dbPromise) return dbPromise;
	dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, DB_VERSION);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(STORE_PENDING_UPLOADS)) {
				db.createObjectStore(STORE_PENDING_UPLOADS, { keyPath: "uploadId" });
			}
			if (!db.objectStoreNames.contains(STORE_OUTPUT_KEYS)) {
				db.createObjectStore(STORE_OUTPUT_KEYS, { keyPath: "runId" });
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
	});
	return dbPromise;
}

function tx<T>(
	store: string,
	mode: IDBTransactionMode,
	run: (s: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	return openDb().then(
		(db) =>
			new Promise<T>((resolve, reject) => {
				const transaction = db.transaction(store, mode);
				const request = run(transaction.objectStore(store));
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
			})
	);
}

export async function idbPut<T>(store: string, value: T): Promise<void> {
	await tx(store, "readwrite", (s) => s.put(value as unknown as never));
}

export async function idbGet<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
	return tx<T | undefined>(store, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>);
}

export async function idbGetAll<T>(store: string): Promise<T[]> {
	return tx<T[]>(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>);
}

export async function idbDelete(store: string, key: IDBValidKey): Promise<void> {
	await tx(store, "readwrite", (s) => s.delete(key));
}

/**
 * IndexedDB is unavailable in some privacy modes and in cross-origin iframes.
 * Callers treat a failure as "no resume available" rather than a hard error —
 * losing resume is an inconvenience; blocking the upload would not be.
 */
export async function idbSafe<T>(op: () => Promise<T>, fallback: T): Promise<T> {
	try {
		return await op();
	} catch {
		return fallback;
	}
}

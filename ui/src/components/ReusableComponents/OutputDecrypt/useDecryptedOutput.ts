import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { selectAccessToken } from "@/store/auth/authSlice";
import { tee_url } from "@/environments/environments";
import { idbGet, idbSafe, STORE_OUTPUT_KEYS } from "@/utils/idb";
import { RUN_ID_KEY } from "@/store/encryption/thunks/encryptFilesThunk";
import { DIRECT_RUN_ID_KEY } from "@/components/pages/LocalFileSelector/LocalFileSelector";
import type { RootState } from "@/store/store";
import type { OutputDownloadRequest, OutputDownloadResponse } from "@/types/outputContainerTypes";
import DownloadWorker from "./outputDownloadWorker.ts?worker";

interface StoredOutputKey {
	runId: string;
	key: CryptoKey;
}

export interface DecryptedOutput {
	blob: Blob;
	filename: string;
	bytes: number;
}

interface State {
	status: "idle" | "loading" | "ready" | "error";
	output: DecryptedOutput | null;
	receivedBytes: number;
	totalBytes: number | null;
	error: string | null;
}

const INITIAL: State = {
	status: "idle",
	output: null,
	receivedBytes: 0,
	totalBytes: null,
	error: null,
};

function runWorker(request: Omit<OutputDownloadRequest, "type">, onProgress: (r: number, t: number | null) => void) {
	const worker = new DownloadWorker();
	return new Promise<DecryptedOutput>((resolve, reject) => {
		worker.onmessage = (event: MessageEvent<OutputDownloadResponse>) => {
			const msg = event.data;
			if (msg.type === "progress") onProgress(msg.receivedBytes, msg.totalBytes);
			else if (msg.type === "success") resolve({ blob: msg.blob, filename: msg.filename, bytes: msg.bytes });
			else reject(new Error(msg.error));
		};
		worker.onerror = (e) =>
			reject(new Error(`Output decryption worker failed: ${e.message || "no reason reported"}`));
		worker.postMessage({ type: "download", ...request } satisfies OutputDownloadRequest);
	});
}

/**
 * Fetch the encrypted output container and decrypt it with this run's key.
 *
 * The enclave encrypts the result to a key this browser generated and wrapped to
 * the attested enclave public key, so the shared dataset key never reaches the
 * browser and the middleware only ever proxies ciphertext. Decryption runs in a
 * worker, streaming, so a large output never lands on the main-thread heap.
 *
 * Fetches once and caches: callers that both display and save the output should
 * not pay for two transfers.
 */
export function useDecryptedOutput(outputBlobUrl: string | undefined, autoLoad = true) {
	const accessToken = useSelector(selectAccessToken);
	const currentJobId = useSelector((s: RootState) => s.jobs.currentJobId);
	const [state, setState] = useState<State>(INITIAL);
	const startedRef = useRef(false);

	const load = useCallback(async () => {
		if (!outputBlobUrl) {
			setState({ ...INITIAL, status: "error", error: "The enclave did not report an output location." });
			return;
		}
		if (!accessToken) {
			setState({ ...INITIAL, status: "error", error: "Your session has expired — sign in again, then retry." });
			return;
		}

		// Three submit paths park the output key in IndexedDB, and they do not
		// agree on how to point at it:
		//
		//   blob-mode job      keyed by job_id, no sessionStorage pointer at all
		//   direct upload      keyed by job_id, pointer in DIRECT_RUN_ID_KEY
		//   legacy bundle      keyed by bundle.runId, pointer in RUN_ID_KEY
		//
		// Reading only RUN_ID_KEY meant a blob-mode run reported its key as
		// missing when it was sitting in IndexedDB the whole time, under the job
		// id — the pointer was simply never written.
		//
		// The store's currentJobId is preferred over both pointers because it is
		// the value the two job paths actually key by, and it survives a reload
		// into a new tab, where sessionStorage would not.
		const runId =
			currentJobId ||
			sessionStorage.getItem(DIRECT_RUN_ID_KEY) ||
			sessionStorage.getItem(RUN_ID_KEY);

		if (!runId) {
			setState({
				...INITIAL,
				status: "error",
				error:
					"This run's decryption key could not be identified. The output can only be opened in the browser session that started the run.",
			});
			return;
		}

		const stored = await idbSafe(() => idbGet<StoredOutputKey>(STORE_OUTPUT_KEYS, runId), undefined);
		if (!stored?.key) {
			setState({
				...INITIAL,
				status: "error",
				error:
					"The decryption key for this run is not in this browser. Outputs are encrypted to a key that never leaves the browser that started the run, so it cannot be recovered elsewhere.",
			});
			return;
		}

		setState({ ...INITIAL, status: "loading" });
		try {
			const output = await runWorker(
				{
					downloadUrl: `${tee_url.url}/enclave/output/download?url=${encodeURIComponent(outputBlobUrl)}`,
					accessToken,
					outputKey: stored.key,
				},
				(receivedBytes, totalBytes) =>
					setState((prev) => (prev.status === "loading" ? { ...prev, receivedBytes, totalBytes } : prev))
			);
			setState({ status: "ready", output, receivedBytes: output.bytes, totalBytes: output.bytes, error: null });
		} catch (e) {
			setState({
				...INITIAL,
				status: "error",
				error: e instanceof Error ? e.message : "Could not open the anonymised output",
			});
		}
	}, [outputBlobUrl, accessToken, currentJobId]);

	useEffect(() => {
		if (!autoLoad || !outputBlobUrl || startedRef.current) return;
		startedRef.current = true;
		void load();
	}, [autoLoad, outputBlobUrl, load]);

	const retry = useCallback(() => {
		startedRef.current = true;
		void load();
	}, [load]);

	return { ...state, retry };
}

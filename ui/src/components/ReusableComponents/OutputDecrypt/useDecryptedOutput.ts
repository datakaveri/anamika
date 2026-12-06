import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { selectAccessToken } from "@/store/auth/authSlice";
import { tee_url } from "@/environments/environments";
import { idbGet, idbSafe, STORE_OUTPUT_KEYS } from "@/utils/idb";
import { resolveRunId } from "@/utils/runId";
import type { RootState } from "@/store/store";
import type { OutputDownloadRequest, OutputDownloadResponse } from "@/types/outputContainerTypes";
import DownloadWorker from "./outputDownloadWorker.ts?worker";
import { useAoOutput } from "@/anamika/wizard/aoOutputContext";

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
	// Inside a confidential-compute run the result comes from the AO job, not the middleware.
	const ao = useAoOutput();

	const load = useCallback(async () => {
		if (ao) {
			setState({ ...INITIAL, status: "loading" });
			try {
				const output = await ao.load();
				setState({ status: "ready", output, receivedBytes: output.bytes, totalBytes: output.bytes, error: null });
			} catch (e) {
				setState({ ...INITIAL, status: "error", error: e instanceof Error ? e.message : "Could not open the anonymised output" });
			}
			return;
		}
		if (!outputBlobUrl) {
			setState({ ...INITIAL, status: "error", error: "The enclave did not report an output location." });
			return;
		}
		if (!accessToken) {
			setState({ ...INITIAL, status: "error", error: "Your session has expired — sign in again, then retry." });
			return;
		}

		// Three submit paths park the output key in IndexedDB and historically
		// disagreed on how to point at it — the blob path wrote no pointer at
		// all, so its key sat in IndexedDB under the job id while this looked up
		// one nobody had stored. resolveRunId knows all of them and prefers the
		// live currentJobId, which is what the records are keyed by and which
		// survives a reload into a new tab.
		const runId = resolveRunId(currentJobId);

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
	}, [outputBlobUrl, accessToken, currentJobId, ao]);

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

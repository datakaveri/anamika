import { downloadResult, type DownloadResult, type FilesLayout } from "./download";
import type { BundleManifest } from "../bundle/manifest";

export type DownloadRequest = {
	type: "download"; downloadUrl: string; jobId: string; manifest?: Pick<BundleManifest, "source_format">;
	keys: { output: CryptoKey; summary: CryptoKey }; baseName?: string; layout?: FilesLayout;
};
export type DownloadResponse =
	| { type: "progress"; done: number; total: number }
	| ({ type: "success" } & DownloadResult)
	| { type: "error"; error: string };

const post = (m: DownloadResponse) => (self as unknown as Worker).postMessage(m);
self.onmessage = async (e: MessageEvent<DownloadRequest>) => {
	if (e.data.type !== "download") return;
	try {
		const r = await downloadResult({ ...e.data, onProgress: (done, total) => post({ type: "progress", done, total }) });
		post({ type: "success", ...r });
	} catch (err) {
		post({ type: "error", error: err instanceof Error ? err.message : String(err) });
	}
};

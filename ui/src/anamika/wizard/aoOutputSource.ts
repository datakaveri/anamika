import type { AoClient } from "../ao/aoClient";
import type { DownloadResult, FilesLayout } from "../transfer/download";
import type { SubmittedJob } from "../jobFlow";
import type { AoOutputSource } from "./aoOutputContext";

/**
 * The loader the output views call: SAS from the AO, decrypt with the job's own
 * keys. One transfer is shared by every consumer (the preview, the Save button
 * and a DICOM/image viewer all ask), and a failure is not cached so Retry works.
 * `download` is injected so this is testable without a worker.
 */
export function makeAoOutputSource(a: {
	ao: Pick<AoClient, "download">;
	secrets: SubmittedJob;
	layout: FilesLayout;
	download: (r: { downloadUrl: string; jobId: string; manifest: SubmittedJob["manifest"]; keys: SubmittedJob["keys"]; layout: FilesLayout }, onProgress?: (d: number, t: number) => void) => Promise<DownloadResult>;
	onResult?: (r: DownloadResult) => void;
	stats?: AoOutputSource["stats"];
}): AoOutputSource {
	let cache: ReturnType<AoOutputSource["load"]> | null = null;
	const jobId = a.secrets.jobId;
	return {
		jobId,
		stats: a.stats,
		load: (onProgress) => {
			cache ??= (async () => {
				const { download_url } = await a.ao.download(jobId);
				const r = await a.download({ downloadUrl: download_url, jobId, manifest: a.secrets.manifest, keys: a.secrets.keys, layout: a.layout }, onProgress);
				a.onResult?.(r);
				if (!r.blob) throw new Error("The job produced no output.");
				return { blob: r.blob, filename: r.filename, bytes: r.blob.size };
			})().catch((e) => { cache = null; throw e; });
			return cache;
		},
	};
}

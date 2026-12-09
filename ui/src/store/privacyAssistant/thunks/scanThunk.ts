import axios from "axios";
import {
	tee_url,
	PRIVACY_MOCK,
	privacy_scan,
	privacy_timeouts,
	direct_upload,
} from "@/environments/environments";
import { Phase1Result } from "@/types/privacyAssistantTypes";
import { buildCsvScanSample, CsvScanSample } from "@/utils/headPreview";
import { toCsvFile } from "@/utils/scanSample";
import type { LocalDatasetFormat } from "@/store/localDataset/localDatasetSlice";
import { MOCK_PHASE1, MOCK_PHASE1_STANDARD } from "../mockData";
import { normalisePhase1Result } from "@/utils/normalisePrivacyResult";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const isStandardDataset = (nameOrUrl: string) =>
	nameOrUrl.toLowerCase().includes("standard");

/**
 * Tell the user the agent saw a sample rather than the whole file.
 *
 * Phase1View already renders `notes` as an info banner, so this surfaces with no
 * new plumbing — and it needs to surface, because every judgement in the result
 * is drawn from these rows alone.
 */
const withSampleNote = (result: Phase1Result, sample: CsvScanSample): Phase1Result => {
	const rows = sample.sampledRows?.toLocaleString() ?? "the first";
	const total = sample.estimatedTotalRows
		? `~${sample.estimatedTotalRows.toLocaleString()}`
		: "the full file";
	return {
		...result,
		notes: [
			...(result.notes ?? []),
			`Only a preview sample is sent to keep the scan fast, so the analysis is based on the first ${rows} rows of ${total}. Columns whose values only vary later in the file may be judged on an incomplete picture.`,
		],
	};
};

export const scanCsvApi = async (
	file: File,
	format?: LocalDatasetFormat,
	jsonObjectIsRecord = false
): Promise<Phase1Result> => {
	if (PRIVACY_MOCK) {
		await delay(1400);
		const base = isStandardDataset(file.name) ? MOCK_PHASE1_STANDARD : MOCK_PHASE1;
		const prefix = isStandardDataset(file.name) ? "mock-standard" : "mock-mismatch";
		return { ...base, session_id: `${prefix}-${Date.now()}` };
	}

	// /privacy/scan only understands CSV, so a JSON or Excel dataset is converted
	// client-side first — no enclave change needed. CSV (and anything else) is
	// passed through untouched. See utils/scanSample.ts.
	const csvFile = await toCsvFile(
		file,
		format,
		direct_upload.previewBytes,
		privacy_scan.maxRows,
		jsonObjectIsRecord
	);

	// Every scan is cut to a small head sample first, regardless of file size, to
	// keep the round trip fast. The caps live in environments.privacy_scan; the
	// cut itself is in utils/headPreview and never parses the whole file.
	const sample = await buildCsvScanSample(
		csvFile,
		privacy_scan.maxBytes,
		privacy_scan.maxRows,
		privacy_scan.probeBytes
	);

	const formData = new FormData();
	formData.append("file", sample.file);
	const res = await axios({
		url: `${tee_url.url}/privacy/scan`,
		method: "post",
		headers: { "content-type": "multipart/form-data" },
		data: formData,
		timeout: privacy_timeouts.scanMs,
	});
	// The service omits empty buckets — see normalisePhase1Result. Normalise
	// before the sample note, so the note appends to a `notes` array that
	// definitely exists.
	const result = normalisePhase1Result(res.data);
	return sample.sampled ? withSampleNote(result, sample) : result;
};

export const scanUrlApi = async (datasetUrl: string): Promise<Phase1Result> => {
	if (PRIVACY_MOCK) {
		await delay(1400);
		const base = isStandardDataset(datasetUrl) ? MOCK_PHASE1_STANDARD : MOCK_PHASE1;
		const prefix = isStandardDataset(datasetUrl) ? "mock-standard" : "mock-mismatch";
		return { ...base, session_id: `${prefix}-${Date.now()}` };
	}
	// No sampling here: the enclave fetches the blob itself, so the request body
	// is a URL and the multipart size limit does not apply.
	const res = await axios({
		url: `${tee_url.url}/privacy/scan`,
		method: "post",
		headers: { "content-type": "application/json" },
		data: { dataset_url: datasetUrl },
		timeout: privacy_timeouts.scanMs,
	});
	return normalisePhase1Result(res.data);
};

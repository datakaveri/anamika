/**
 * Client for the Document OCR + PII masking service (OCR_URL).
 *
 *   POST /run          PaddleOCR-VL text, PP-OCRv5 word boxes
 *   POST /chandra/run  Chandra text, PP-OCRv5 word boxes
 *
 * One multipart field "file" (PDF, image or .docx, at most 20 MB). The service
 * handles one request at a time and a page takes 10–40 s, so callers send files
 * one after another. It writes the upload to a temporary folder and deletes it
 * when the request ends; the results exist only in this browser.
 *
 * Response for a PDF or image: { text, pages: [{original, masked}], entities }
 * where original/masked are JPEG data URLs (long side at most 1400 px).
 * For a .docx: { docx (base64), filename, text (already redacted), entities,
 * images, warnings, removed, attributes_cleared, pages: [] }.
 */
import { OCR_NEEDS_KEY, OCR_URL } from "@/environments/environments";
import { getOcrKey } from "@/utils/devMode";

export type OcrEngine = "paddle" | "chandra";

export const OCR_ENGINES: Record<OcrEngine, { label: string; route: string; hint: string }> = {
	paddle: { label: "PaddleOCR-VL", route: "/run", hint: "Default. Reads printed and handwritten Hindi/English." },
	chandra: { label: "Chandra", route: "/chandra/run", hint: "Alternative reader; compare when Paddle garbles a page." },
};

/**
 * What reads a file: one of the OCR engines, or nobody. "manual" opens the pages
 * in the browser (localPages.ts) for the user to draw every box; no text, no
 * detections, nothing sent to the service.
 */
export type Reader = OcrEngine | "manual";

export const READERS: Record<Reader, { label: string; hint: string }> = {
	paddle: OCR_ENGINES.paddle,
	chandra: OCR_ENGINES.chandra,
	manual: {
		label: "Manual",
		hint: "No reading or detection: pages open here and you draw a box over everything to hide. PDF and images only; the file never leaves this browser.",
	},
};

export const isManual = (r: Reader) => r === "manual";

export const OCR_ACCEPT = ".pdf,.png,.jpg,.jpeg,.tif,.tiff,.bmp,.webp,.docx";
export const OCR_MAX_BYTES = 20 * 1024 * 1024;

export interface OcrEntity {
	label: string;
	text: string;
	page?: number;
	/** false: found in the text but not on the page image, so NOT masked there. */
	located?: boolean;
	/** .docx only */
	part?: string;
	propagated?: boolean;
}

export interface OcrResult {
	text: string;
	pages: { original: string; masked: string }[];
	entities: OcrEntity[];
	docx?: string;
	filename?: string;
	warnings?: string[];
	removed?: string[];
	images?: { part?: string; target?: string; action: string }[];
}

export const isDocx = (r: OcrResult) => typeof r.docx === "string";

/** Detections the service could not place on the page image (left visible). */
export const unmasked = (r: OcrResult) =>
	isDocx(r) ? [] : r.entities.filter((e) => e.located === false);

// The access key for the deployed route (see OCR_URL); harmless on the dev proxy.
const keyHeaders = (): Record<string, string> => {
	const k = getOcrKey();
	return k ? { "X-OCR-Key": k } : {};
};

export const OCR_KEY_MESSAGE = "OCR access key missing or wrong. Enter it in Settings → Developer mode.";

export async function pingOcr(signal?: AbortSignal): Promise<boolean> {
	try {
		const r = await fetch(`${OCR_URL}/openapi.json`, { signal, cache: "no-store", headers: keyHeaders() });
		return r.ok;
	} catch {
		return false;
	}
}

export async function runOcr(file: File, engine: OcrEngine, signal?: AbortSignal): Promise<OcrResult> {
	const body = new FormData();
	body.append("file", file, file.name);
	let r: Response;
	try {
		r = await fetch(`${OCR_URL}${OCR_ENGINES[engine].route}`, { method: "POST", body, signal, headers: keyHeaders() });
	} catch (e) {
		if ((e as Error).name === "AbortError") throw e;
		throw new Error("OCR service unreachable. Is the OCRPipeline VM running? It shuts down at 20:00 IST.");
	}
	if (r.status === 403 && OCR_NEEDS_KEY) throw new Error(OCR_KEY_MESSAGE);
	if (!r.ok) {
		let msg = await r.text();
		try {
			msg = JSON.parse(msg).detail ?? msg;
		} catch {
			/* not JSON */
		}
		throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
	}
	return (await r.json()) as OcrResult;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * OCR text with each detected value replaced by [LABEL]. Longest values first,
 * so "Ramesh Kumar Verma" is replaced before "Ramesh" could split it.
 * A .docx result's text is already redacted by the service.
 */
export function redactText(text: string, entities: OcrEntity[]): string {
	const values = [...new Map(entities.filter((e) => e.text.trim()).map((e) => [e.text, e.label])).entries()]
		.sort((a, b) => b[0].length - a[0].length);
	let out = text;
	for (const [value, label] of values) out = out.replace(new RegExp(escapeRe(value), "g"), `[${label}]`);
	return out;
}

export const dataUrlBytes = (url: string): Uint8Array => {
	const bin = atob(url.slice(url.indexOf(",") + 1));
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
};

export const stem = (name: string) => name.replace(/\.[^.]+$/, "");

/**
 * Files from a drop, walking into dropped folders. dataTransfer.files lists a
 * dropped folder as one empty, unreadable "file", so folders are read through
 * the entries API instead (readEntries returns at most ~100 per call, hence the
 * loop). Hidden files (".DS_Store" etc.) are left out.
 */
export async function collectDroppedFiles(dt: DataTransfer): Promise<{ files: File[]; fromFolder: boolean }> {
	const entries = Array.from(dt.items)
		.map((it) => (it.kind === "file" ? it.webkitGetAsEntry?.() : null))
		.filter((e): e is FileSystemEntry => !!e);
	if (!entries.some((e) => e.isDirectory)) return { files: Array.from(dt.files), fromFolder: false };

	const files: File[] = [];
	const walk = async (entry: FileSystemEntry): Promise<void> => {
		if (entry.name.startsWith(".")) return;
		if (entry.isFile) {
			files.push(await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)));
			return;
		}
		const reader = (entry as FileSystemDirectoryEntry).createReader();
		for (;;) {
			const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
			if (!batch.length) break;
			for (const child of batch) await walk(child);
		}
	};
	for (const e of entries) await walk(e);
	return { files, fromFolder: true };
}

export function downloadBlob(blob: Blob, filename: string) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

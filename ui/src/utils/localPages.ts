/**
 * Pages of a PDF or image as JPEG data URLs, made in this browser: the input of
 * the Document OCR page's manual mode, where nothing is read or detected and
 * the user draws every redaction box.
 *
 * The result has the same shape as the OCR service's (ocrRedact.ts OcrResult)
 * with `original` and `masked` the same image, no text and no detections, so
 * the page viewer, manual boxes, redacted PDF and session file all work on it
 * unchanged. Nothing is sent anywhere.
 *
 * PDFs are drawn with pdf.js, loaded only when the first PDF is opened (it is
 * about 1 MB, and the worker about as much again).
 */
import type { OcrResult } from "@/utils/ocrRedact";

/** Types the browser can draw. TIFF is not among them (Chrome and Firefox cannot decode it). */
export const LOCAL_ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.bmp";

/**
 * Long side of a page image in pixels. The OCR service returns 1400 px; manual
 * pages get more, since the user reads small print on them to place boxes and
 * they become the redacted PDF (2000 px on A4 is about 170 dpi).
 */
export const LOCAL_LONG_SIDE = 2000;

/** Manual files are not uploaded, so the OCR service's 20 MB cap does not apply; this one guards the tab's memory. */
export const LOCAL_MAX_BYTES = 100 * 1024 * 1024;

/** Above this the tab holds too many page images in memory. */
export const LOCAL_MAX_PAGES = 300;

const JPEG_QUALITY = 0.9;

export const isLocalType = (name: string) =>
	LOCAL_ACCEPT.split(",").includes(name.slice(name.lastIndexOf(".")).toLowerCase());

/**
 * Scale that brings the long side of a w×h page to `longSide`, never above
 * `maxUpscale`. PDF pages are vector, so they take no cap (the long side bounds
 * the pixels); images pass 1 so they are never enlarged.
 */
export function fitScale(w: number, h: number, longSide = LOCAL_LONG_SIDE, maxUpscale = Infinity): number {
	const side = Math.max(w, h);
	if (!(side > 0)) throw new Error("Page has no size");
	return Math.min(longSide / side, maxUpscale);
}

function canvasOf(w: number, h: number) {
	const c = document.createElement("canvas");
	c.width = Math.max(1, Math.round(w));
	c.height = Math.max(1, Math.round(h));
	const g = c.getContext("2d")!;
	// White under everything: transparent PNG areas and PDF pages without a
	// background would otherwise turn black in the JPEG.
	g.fillStyle = "#fff";
	g.fillRect(0, 0, c.width, c.height);
	return { c, g };
}

const page = (url: string) => ({ original: url, masked: url });

async function imagePages(file: File): Promise<OcrResult["pages"]> {
	let bmp: ImageBitmap;
	try {
		// Applies the photo's EXIF orientation, as an <img> would.
		bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
	} catch {
		throw new Error("The browser could not open this image");
	}
	try {
		const s = fitScale(bmp.width, bmp.height, LOCAL_LONG_SIDE, 1);
		const { c, g } = canvasOf(bmp.width * s, bmp.height * s);
		g.imageSmoothingQuality = "high";
		g.drawImage(bmp, 0, 0, c.width, c.height);
		return [page(c.toDataURL("image/jpeg", JPEG_QUALITY))];
	} finally {
		bmp.close();
	}
}

async function loadPdfjs() {
	const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
	pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
	return pdfjs;
}

async function pdfPages(file: File, signal?: AbortSignal, onPage?: (done: number, total: number) => void) {
	const pdfjs = await loadPdfjs();
	const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
	let doc;
	try {
		doc = await task.promise;
	} catch (e) {
		const name = (e as Error).name;
		if (name === "PasswordException") throw new Error("This PDF is password-protected");
		if (name === "InvalidPDFException") throw new Error("Not a valid PDF");
		throw e;
	}
	try {
		if (doc.numPages > LOCAL_MAX_PAGES) {
			throw new Error(`${doc.numPages} pages: manual mode opens at most ${LOCAL_MAX_PAGES}. Split the PDF first.`);
		}
		const pages: OcrResult["pages"] = [];
		for (let i = 1; i <= doc.numPages; i++) {
			if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
			const p = await doc.getPage(i);
			const base = p.getViewport({ scale: 1 });
			const viewport = p.getViewport({ scale: fitScale(base.width, base.height) });
			const { c, g } = canvasOf(viewport.width, viewport.height);
			await p.render({ canvasContext: g, viewport }).promise;
			pages.push(page(c.toDataURL("image/jpeg", JPEG_QUALITY)));
			p.cleanup();
			onPage?.(i, doc.numPages);
		}
		return pages;
	} finally {
		await doc.destroy();
	}
}

/** The file's pages, ready to draw redaction boxes on. */
export async function localPages(
	file: File,
	signal?: AbortSignal,
	onPage?: (done: number, total: number) => void,
): Promise<OcrResult> {
	if (!isLocalType(file.name)) throw new Error("Manual mode opens PDF, PNG, JPEG, WebP and BMP files");
	const pages = /\.pdf$/i.test(file.name) ? await pdfPages(file, signal, onPage) : await imagePages(file);
	return { text: "", pages, entities: [] };
}

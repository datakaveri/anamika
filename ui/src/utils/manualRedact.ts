/**
 * Manual redaction boxes, the detected-PII list, and session save/restore for
 * the Document OCR page (/dev/ocr).
 *
 * A manual box is drawn on the redacted page image, in that image's own pixels.
 * It either covers a detection the service could not place on the page
 * (`covers` = its index in result.entities) or something the service did not
 * detect at all (label + the text the user typed). Boxes are burnt into the
 * page pixels before a redacted PDF is built, so nothing under them survives.
 */
import { OcrEntity, OcrResult, isDocx, redactText } from "./ocrRedact";

export interface ManualBox {
	id: string;
	/** 1-based page number */
	page: number;
	x: number;
	y: number;
	w: number;
	h: number;
	/** Index in result.entities of the unplaced detection this box covers. */
	covers?: number;
	/** For a box that covers nothing detected: what it hides. */
	label: string;
	text: string;
}

export const MANUAL_LABELS = ["PERSON", "PHONE", "AADHAAR", "PAN", "ADDRESS", "EMAIL", "ID NUMBER", "OTHER"];

export type MaskedState = "Yes" | "Not on page" | "Manually redacted";

export interface PiiRow {
	page?: number;
	label: string;
	text: string;
	masked: MaskedState;
	/** .docx: the part of the Word file the value was in */
	where?: string;
	/** index in result.entities, or undefined for a box with no detection */
	entity?: number;
	box?: string;
}

const covered = (manual?: ManualBox[]) =>
	new Set((manual ?? []).filter((b) => b.covers !== undefined).map((b) => b.covers as number));

/** Detections still visible on the redacted pages: not placed by the service and not covered by hand. */
export function stillVisible(result: OcrResult, manual?: ManualBox[]): (OcrEntity & { index: number })[] {
	if (isDocx(result)) return [];
	const done = covered(manual);
	return result.entities
		.map((e, index) => ({ ...e, index }))
		.filter((e) => e.located === false && !done.has(e.index));
}

/** Every detection plus every manual box that covers something undetected, in page order. */
export function piiRows(result: OcrResult, manual?: ManualBox[]): PiiRow[] {
	const done = covered(manual);
	const rows: PiiRow[] = result.entities.map((e, i) => ({
		page: e.page,
		label: e.label,
		text: e.text,
		where: isDocx(result) ? (e.part ?? "").replace(/^word\//, "") : undefined,
		entity: i,
		masked: isDocx(result) || (e.located !== false && !done.has(i)) ? "Yes" : done.has(i) ? "Manually redacted" : "Not on page",
	}));
	// A detection already masked by the service and also boxed by hand stays "Yes";
	// one that was not placed and is boxed becomes "Manually redacted" above.
	for (const b of manual ?? []) {
		if (b.covers !== undefined) continue;
		rows.push({ page: b.page, label: b.label, text: b.text.trim() || "(text not entered)", masked: "Manually redacted", box: b.id });
	}
	return rows.sort((a, b) => (a.page ?? 0) - (b.page ?? 0));
}

const csvCell = (v: unknown) => {
	const s = String(v ?? "");
	return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV of the PII list. UTF-8 with a BOM so Excel shows Hindi correctly. Holds the original values: private. */
export function piiCsv(rows: (PiiRow & { file: string })[]): string {
	const head = ["file", "page", "type", "value", "masked"];
	const body = rows.map((r) => [r.file, r.page ?? r.where ?? "", r.label, r.text, r.masked].map(csvCell).join(","));
	return "﻿" + [head.join(","), ...body].join("\r\n") + "\r\n";
}

/** Redacted text including what the manual boxes hide (the typed text of boxes that cover no detection). */
export function redactedText(result: OcrResult, manual?: ManualBox[]): string {
	if (isDocx(result)) return result.text;
	const extra = (manual ?? []).filter((b) => b.covers === undefined && b.text.trim()).map((b) => ({ label: b.label, text: b.text.trim() }));
	return redactText(result.text, [...result.entities, ...extra]);
}

/** The redacted page image with the manual boxes burnt in (JPEG data URL). */
export async function burnBoxes(maskedUrl: string, boxes: ManualBox[], pad = 2): Promise<string> {
	if (!boxes.length) return maskedUrl;
	const img = new Image();
	img.src = maskedUrl;
	await img.decode();
	const c = document.createElement("canvas");
	c.width = img.naturalWidth;
	c.height = img.naturalHeight;
	const g = c.getContext("2d")!;
	g.drawImage(img, 0, 0);
	g.fillStyle = "#000";
	for (const b of boxes) g.fillRect(b.x - pad, b.y - pad, b.w + 2 * pad, b.h + 2 * pad);
	return c.toDataURL("image/jpeg", 0.92);
}

/**
 * The box's area of the ORIGINAL page (same pixel size as the redacted one),
 * padded and enlarged, as a PNG to send to the OCR service. The service returns
 * page text but no word positions, so the text under a hand-drawn box can only
 * be found by reading that area again.
 */
export async function cropForOcr(
	pageUrl: string,
	b: { x: number; y: number; w: number; h: number },
	pad = 10,
	scale = 2,
): Promise<File> {
	const img = new Image();
	img.src = pageUrl;
	await img.decode();
	const x = Math.max(0, b.x - pad);
	const y = Math.max(0, b.y - pad);
	const w = Math.min(img.naturalWidth - x, b.w + 2 * pad);
	const h = Math.min(img.naturalHeight - y, b.h + 2 * pad);
	const c = document.createElement("canvas");
	c.width = Math.round(w * scale);
	c.height = Math.round(h * scale);
	const g = c.getContext("2d")!;
	g.fillStyle = "#fff";
	g.fillRect(0, 0, c.width, c.height);
	g.imageSmoothingQuality = "high";
	g.drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
	const blob = await new Promise<Blob>((res, rej) => c.toBlob((bl) => (bl ? res(bl) : rej(new Error("crop failed"))), "image/png"));
	return new File([blob], "manual_box.png", { type: "image/png" });
}

/** OCR text of a small crop as one line: markup, table pipes and extra spaces removed. */
export const cleanCropText = (t: string) =>
	t
		.replace(/<[^>]+>/g, " ")
		.replace(/[#*|_`>]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();

/* ── Session save / restore ───────────────────────────────────────────────
 * Results live only in the browser tab. A session file holds every finished
 * file's result (page images, detections, text) and its manual boxes, so work
 * survives a reload. It contains the original pages and values: keep it private.
 */
export const SESSION_FORMAT = "anamika-ocr-session";

export interface SessionEntry {
	name: string;
	bytes: number;
	engine: "paddle" | "chandra";
	seconds?: number;
	result: OcrResult;
	manual?: ManualBox[];
}

export function sessionJson(entries: SessionEntry[]): string {
	return JSON.stringify({ format: SESSION_FORMAT, version: 1, saved_at: new Date().toISOString(), items: entries });
}

export function parseSession(text: string): SessionEntry[] {
	const j = JSON.parse(text);
	if (j?.format !== SESSION_FORMAT || !Array.isArray(j.items)) throw new Error("Not an OCR session file");
	return j.items.filter((it: SessionEntry) => it?.result && Array.isArray(it.result.entities));
}

/**
 * Folder upload: many files of one type, sent to the enclave as ONE tar file.
 *
 * Why tar and not zip. The upload worker's memory budget is 2 x chunkSize no
 * matter how big the dataset is, and it holds only because a File is sliced
 * lazily. A tar can be assembled as a Blob whose parts are the picked File
 * handles themselves plus 512-byte headers — no file is read to build it, and
 * the worker slices it exactly like a single file. A zip cannot: every entry's
 * local header carries a CRC-32 of its contents, so building one means reading
 * the whole folder once before the upload even starts (and again to send it).
 * Compression would buy nothing either — the bytes are encrypted right after.
 *
 * The archive is uncompressed POSIX (pax) tar: ustar headers, with a pax
 * extended header for any path that does not fit ustar's 100-byte ASCII name
 * field. Python's `tarfile.open(path, "r:")` reads it with no extra dependency.
 * See docs/folder-upload.md for what the enclave side receives.
 *
 * Output is deterministic for the same folder — entries sorted by path, mtimes
 * taken from the files, the bundle's own lastModified the newest of those — so
 * re-selecting the folder after a reload rebuilds a byte-identical bundle and
 * the interrupted upload can resume onto it.
 */

import type { LocalDatasetFormat } from "@/store/localDataset/localDatasetSlice";

const BLOCK = 512;

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"];

/** Dataset format from a file name's extension, or null when it has none we accept. */
export function detectDatasetFormat(fileName: string): LocalDatasetFormat | null {
	const ext = fileName.toLowerCase().split(".").pop() ?? "";
	if (ext === "csv") return "csv";
	if (ext === "json") return "json";
	if (ext === "xlsx" || ext === "xls") return "excel";
	if (ext === "dcm") return "dicom";
	if (IMAGE_EXTENSIONS.includes(ext)) return "image";
	return null;
}

/**
 * Scanner exports are very often extension-less (IM0001) or named by SOP
 * Instance UID (1.2.840.113619…), so an extension check alone would reject a
 * real DICOM series. The Part 10 preamble is 128 bytes followed by "DICM".
 */
async function isDicomByContent(file: File): Promise<boolean> {
	if (file.size < 132) return false;
	const magic = new Uint8Array(await file.slice(128, 132).arrayBuffer());
	return magic[0] === 0x44 && magic[1] === 0x49 && magic[2] === 0x43 && magic[3] === 0x4d;
}

/** OS and VCS litter that ends up in any real folder and is never data. */
function isJunk(segments: string[]): boolean {
	const name = segments[segments.length - 1];
	return (
		segments.some((s) => s.startsWith(".") || s === "__MACOSX") ||
		name === "Thumbs.db" ||
		name === "desktop.ini"
	);
}

export interface FolderEntry {
	/** Path inside the folder, "/"-separated, without the folder's own name. */
	path: string;
	file: File;
}

export interface FolderSelection {
	folderName: string;
	format: LocalDatasetFormat;
	/** Sorted by path — the order they are archived in. */
	entries: FolderEntry[];
	/** Paths left out because their type is not one we accept, or they are empty. */
	skipped: string[];
	totalBytes: number;
}

export class FolderSelectionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "FolderSelectionError";
	}
}

const FORMAT_NAME: Record<LocalDatasetFormat, string> = {
	csv: "CSV",
	json: "JSON",
	excel: "Excel",
	dicom: "DICOM",
	image: "image",
};

/**
 * Sort a picked folder into the files to send, and check they are one type.
 *
 * `relativePath` is what an <input webkitdirectory> reports as
 * File.webkitRelativePath: "<folder>/<sub>/<name>". Taking it as a separate
 * field rather than reading it off the File keeps this testable — the property
 * is read-only and cannot be set on a constructed File.
 */
export async function collectFolder(
	picked: Array<{ file: File; relativePath: string }>,
	allowed: LocalDatasetFormat[]
): Promise<FolderSelection> {
	if (!picked.length) throw new FolderSelectionError("This folder is empty.");

	const folderName = picked[0].relativePath.split("/")[0] || "folder";
	const byFormat = new Map<LocalDatasetFormat, FolderEntry[]>();
	const skipped: string[] = [];

	const classify = async ({ file, relativePath }: { file: File; relativePath: string }) => {
		const segments = relativePath.split("/");
		const inner = segments.length > 1 ? segments.slice(1) : segments;
		const path = inner.join("/");
		if (isJunk(inner)) return;
		if (file.size === 0) {
			skipped.push(path);
			return;
		}
		let format = detectDatasetFormat(file.name);
		if (!format && (await isDicomByContent(file))) format = "dicom";
		if (!format || !allowed.includes(format)) {
			skipped.push(path);
			return;
		}
		const list = byFormat.get(format) ?? [];
		list.push({ path, file });
		byFormat.set(format, list);
	};

	// Bounded fan-out: the DICOM sniff is a 4-byte read, but ten thousand of
	// them at once is ten thousand open file reads.
	for (let i = 0; i < picked.length; i += 64) {
		await Promise.all(picked.slice(i, i + 64).map(classify));
	}

	if (byFormat.size === 0) {
		throw new FolderSelectionError(
			`No supported files were found in "${folderName}". A folder must hold ` +
				`${allowed.map((f) => FORMAT_NAME[f]).join(", ")} files.`
		);
	}
	if (byFormat.size > 1) {
		const mix = [...byFormat.entries()]
			.sort((a, b) => b[1].length - a[1].length)
			.map(([f, list]) => `${list.length} ${FORMAT_NAME[f]}`)
			.join(", ");
		throw new FolderSelectionError(
			`"${folderName}" mixes file types (${mix}). Every file in a folder is run with ` +
				`the same configuration, so the folder must hold a single type.`
		);
	}

	const [format, entries] = [...byFormat.entries()][0];
	// Code-unit order, not localeCompare: the archive must come out identical on
	// every machine for a resume to match.
	entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
	skipped.sort();

	return {
		folderName,
		format,
		entries,
		skipped,
		totalBytes: entries.reduce((n, e) => n + e.file.size, 0),
	};
}

// --- tar ---------------------------------------------------------------------

const encoder = new TextEncoder();

function writeString(block: Uint8Array, offset: number, length: number, value: string) {
	const bytes = encoder.encode(value);
	block.set(bytes.subarray(0, length), offset);
}

/** NUL-terminated octal, zero-padded to fill `length`. */
function writeOctal(block: Uint8Array, offset: number, length: number, value: number) {
	writeString(block, offset, length - 1, value.toString(8).padStart(length - 1, "0"));
}

/** A path ustar can store as-is: ASCII, and short enough for the name field. */
function fitsUstarName(path: string): boolean {
	return path.length <= 100 && /^[\x20-\x7e]*$/.test(path);
}

/** 11 octal digits — the ustar size field's ceiling (8 GiB - 1). */
const USTAR_MAX_SIZE = 0o77777777777;

function header(name: string, size: number, mtime: number, type: "0" | "x"): Uint8Array {
	const block = new Uint8Array(BLOCK);
	writeString(block, 0, 100, name);
	writeOctal(block, 100, 8, 0o644); // mode
	writeOctal(block, 108, 8, 0); // uid
	writeOctal(block, 116, 8, 0); // gid
	writeOctal(block, 124, 12, Math.min(size, USTAR_MAX_SIZE));
	writeOctal(block, 136, 12, mtime);
	block[156] = type.charCodeAt(0);
	writeString(block, 257, 6, "ustar\0");
	writeString(block, 263, 2, "00");

	// Checksum: sum of all header bytes with the checksum field read as spaces.
	block.fill(0x20, 148, 156);
	let sum = 0;
	for (let i = 0; i < BLOCK; i++) sum += block[i];
	writeString(block, 148, 7, sum.toString(8).padStart(6, "0") + "\0");
	return block;
}

/** One pax record: "<len> <key>=<value>\n", where <len> counts itself. */
function paxRecord(key: string, value: string): string {
	const body = ` ${key}=${value}\n`;
	const bodyLength = encoder.encode(body).length;
	let length = bodyLength + 1;
	while (length !== bodyLength + String(length).length) length = bodyLength + String(length).length;
	return `${length}${body}`;
}

function padding(size: number): Uint8Array | null {
	const rest = size % BLOCK;
	return rest ? new Uint8Array(BLOCK - rest) : null;
}

/**
 * The entries a bundle was built from. A tar cannot be sliced back into files
 * without parsing it; the confidential-compute path uploads one part per file
 * and needs the files themselves, so the bundle remembers them (weakly: it
 * goes when the bundle does).
 */
const bundleEntries = new WeakMap<File, FolderEntry[]>();
export const entriesOfBundle = (bundle: File | null | undefined): FolderEntry[] | undefined => (bundle ? bundleEntries.get(bundle) : undefined);

/**
 * The tar as a File. Nothing is read here — the File's parts are the original
 * handles, so the bytes are pulled from disk only when the upload worker
 * slices each chunk.
 */
export function buildTarBundle(selection: FolderSelection): File {
	const parts: BlobPart[] = [];
	let newest = 0;

	for (const { path, file } of selection.entries) {
		const mtime = Math.floor(file.lastModified / 1000);
		newest = Math.max(newest, file.lastModified);

		const pax: string[] = [];
		if (!fitsUstarName(path)) pax.push(paxRecord("path", path));
		if (file.size > USTAR_MAX_SIZE) pax.push(paxRecord("size", String(file.size)));
		if (pax.length) {
			const data = encoder.encode(pax.join(""));
			parts.push(header("././@PaxHeader", data.length, mtime, "x"), data);
			const pad = padding(data.length);
			if (pad) parts.push(pad);
		}

		// With a pax path the ustar name is only a fallback for readers that
		// ignore pax; keep it ASCII and short.
		const fallbackName = pax.length ? path.replace(/[^\x20-\x7e]/g, "_").slice(-100) : path;
		parts.push(header(fallbackName, file.size, mtime, "0"), file);
		const pad = padding(file.size);
		if (pad) parts.push(pad);
	}

	// End of archive: two zero blocks.
	parts.push(new Uint8Array(BLOCK * 2));

	const bundle = new File(parts, `${selection.folderName}.tar`, {
		type: "application/x-tar",
		lastModified: newest,
	});
	bundleEntries.set(bundle, selection.entries);
	return bundle;
}

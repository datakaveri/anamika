import { useRef, useState, DragEvent, ChangeEvent } from "react";
import { Alert, Box, Button, Chip, CircularProgress, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { parseDicomBuffer, dicomToRow } from "@/utils/dicom";

export type FileType = "csv" | "excel" | "json" | "dicom" | "image";

export interface UploadedSheet {
	name: string;
	rows: Record<string, unknown>[];
}

/**
 * Drop zone for the "I have data on cloud" flow.
 *
 * Wording is specific to that flow — the file picked here is a SAMPLE, read for
 * its column names so the pipeline can be configured, while the real dataset
 * stays in the user's cloud storage and is fetched by the enclave. That is not
 * obvious from a generic "Upload a file", and a user who thinks they are
 * uploading their dataset will wonder why they are asked for blob URLs two steps
 * later. LocalDataSelector is the only caller; if this is ever reused for a flow
 * where the file IS the data, the copy below needs a prop.
 */
interface FileUploaderProps {
	onFileLoad: (
		data: Record<string, unknown>[],
		fileName: string,
		file: File,
		format: FileType,
		/** All sheets, unsliced — only present for multi-sheet Excel uploads.
		 * The UI never joins them; each sheet is passed through as-is so the
		 * backend can join on a user-selected (or auto-detected) key. */
		sheets?: UploadedSheet[]
	) => void;
	onError?: (msg: string) => void;
	/** Restrict which formats can be uploaded. Defaults to all four. */
	allowedFormats?: FileType[];
	/**
	 * "dropzone" (default) is the standalone drag & drop panel. "button" is the
	 * compact form for a card that already carries the explanation — it matches
	 * the local-file card's own Upload button so the two choices read as the
	 * same kind of action rather than one panel and one button.
	 */
	variant?: "dropzone" | "button";
	/** Fired when the picker is opened, before the OS dialog — lets a caller
	 *  mark its card as the selected source on the same single click. */
	onPick?: () => void;
	/**
	 * Fired once a picked file has passed type validation and is about to be
	 * read, before any parsing.
	 *
	 * Parsing happens here but the wait is felt in the CALLER's layout — it is the
	 * caller that swaps this card out for a preview. Without this hook the caller
	 * cannot know a read is running, so the gap between the picker closing and
	 * onFileLoad landing is a page with nothing on it. For a multi-MB workbook or
	 * JSON that gap is seconds long and reads as a hang.
	 */
	onLoadStart?: (file: File) => void;
	/**
	 * The real dataset is a FOLDER of files of this one's type, and this file is
	 * one of them. Changes the copy, and reads a top-level JSON object as one
	 * record — a one-patient-per-file folder — even when it holds a list field.
	 */
	sampleOfFolder?: boolean;
}

const ALL_FORMATS: FileType[] = ["csv", "excel", "json", "dicom", "image"];

const EXTENSIONS: Record<FileType, string> = {
	csv: ".csv",
	excel: ".xlsx,.xls",
	json: ".json",
	dicom: ".dcm",
	image: ".png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp",
};

const LABEL: Record<FileType, string> = {
	csv: "CSV",
	excel: "Excel",
	json: "JSON",
	dicom: "DICOM",
	image: "Image",
};

const FORMAT_DESCRIPTION: Record<FileType, string> = {
	csv: "CSV",
	excel: "Excel (.xlsx / .xls)",
	json: "JSON",
	dicom: "DICOM (.dcm)",
	image: "Image (.png / .jpg / .webp / .tif)",
};

function describeFormats(formats: FileType[]): string {
	const parts = formats.map((f) => FORMAT_DESCRIPTION[f]);
	if (parts.length === 1) return `${parts[0]} only`;
	if (parts.length === 0) return "";
	return parts.slice(0, -1).join(", ") + ", or " + parts[parts.length - 1];
}

const COLOR: Record<FileType, "success" | "warning" | "info" | "secondary" | "primary"> = {
	csv: "success",
	excel: "warning",
	json: "info",
	dicom: "secondary",
	image: "primary",
};

function detectType(name: string): FileType | null {
	const ext = name.split(".").pop()?.toLowerCase() ?? "";
	if (ext === "csv") return "csv";
	if (ext === "xlsx" || ext === "xls") return "excel";
	if (ext === "json") return "json";
	if (ext === "dcm") return "dicom";
	if (["png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"].includes(ext)) return "image";
	return null;
}

function flattenJson(raw: unknown, objectIsRecord = false): Record<string, unknown>[] | null {
	if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === "object" && raw[0] !== null) {
		return raw as Record<string, unknown>[];
	}
	if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
		if (objectIsRecord) return [raw as Record<string, unknown>];
		// Find the first array-of-objects key
		for (const val of Object.values(raw as Record<string, unknown>)) {
			if (Array.isArray(val) && val.length > 0 && typeof val[0] === "object") {
				return val as Record<string, unknown>[];
			}
		}
		// No list of records inside: the object is the record.
		return [raw as Record<string, unknown>];
	}
	return null;
}

const FileUploader = ({
	onFileLoad,
	onError,
	allowedFormats = ALL_FORMATS,
	variant = "dropzone",
	onPick,
	onLoadStart,
	sampleOfFolder = false,
}: FileUploaderProps) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const accepted = allowedFormats.map((f) => EXTENSIONS[f]).join(",");
	const inputRef = useRef<HTMLInputElement>(null);
	const [dragOver, setDragOver] = useState(false);
	const [loadedFile, setLoadedFile] = useState<{ name: string; type: FileType } | null>(null);
	const [error, setError] = useState<string>("");
	/** Name of the file currently being read; null when nothing is in flight. */
	const [parsingName, setParsingName] = useState<string | null>(null);

	// Excel-specific: how many sheets the last uploaded workbook had (info only —
	// all sheets are always emitted together; see UploadedSheet in props).
	const [sheetCount, setSheetCount] = useState(0);

	const emit = (
		data: Record<string, unknown>[],
		fileName: string,
		file: File,
		format: FileType,
		sheets?: UploadedSheet[]
	) => {
		setError("");
		// The success chip is set HERE, not when the file was picked. It used to go
		// up the instant a name was known, so a large file showed "loaded" with its
		// columns still being parsed — the one moment the user most needs to be told
		// to wait was the moment they were told it was done.
		setParsingName(null);
		setLoadedFile({ name: file.name, type: format });
		onFileLoad(data, fileName, file, format, sheets);
	};

	const fail = (msg: string) => {
		setParsingName(null);
		setError(msg);
		onError?.(msg);
	};

	const processExcelWorkbook = (wb: XLSX.WorkBook, file: File) => {
		const sheets: UploadedSheet[] = wb.SheetNames.map((name) => ({
			name,
			rows: XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[name], {
				defval: "",
			}),
		}));
		if (!sheets.some((s) => s.rows.length)) {
			fail("Excel file has no data in any sheet");
			return;
		}
		setSheetCount(sheets.length);
		const baseName = file.name.replace(/\.(xlsx?)/i, "");
		// `data` (first sheet's rows) drives filename/rowCount fallback only —
		// the caller reads the full column set from `sheets`, not from `data`.
		emit(sheets[0]?.rows ?? [], baseName, file, "excel", sheets);
	};

	const processFile = (file: File) => {
		const type = detectType(file.name);
		if (!type) {
			fail(`Unsupported file type. Upload a ${accepted} file.`);
			return;
		}
		if (!allowedFormats.includes(type)) {
			fail(
				`${LABEL[type]} isn't supported here — upload a ${accepted} file.`
			);
			return;
		}

		// Clear the previous file's result before this one's read starts — leaving
		// it up would attribute the old file's columns to the new name.
		setLoadedFile(null);
		setSheetCount(0);
		setError("");
		setParsingName(file.name);
		onLoadStart?.(file);

		if (type === "csv") {
			Papa.parse(file, {
				header: true,
				skipEmptyLines: true,
				complete: (res) => {
					if (res.errors.length) { fail(`CSV parse error: ${res.errors[0].message}`); return; }
					if (!res.data.length) { fail("CSV file is empty"); return; }
					emit(res.data as Record<string, unknown>[], file.name.replace(/\.csv$/i, ""), file, "csv");
				},
				error: (err) => fail(`CSV read error: ${err.message}`),
			});
			return;
		}

		if (type === "image") {
			// Nothing to parse: the enclave redacts pixels, and the browser only needs
			// the File itself to render a preview. Emit a single descriptive row so
			// downstream code that expects at least one row still works.
			emit(
				[{ file: file.name, size: file.size, type: file.type || "image" }],
				file.name.replace(/\.(png|jpe?g|bmp|tiff?|webp)$/i, ""),
				file,
				"image"
			);
			return;
		}

		const reader = new FileReader();

		if (type === "dicom") {
			reader.onload = (e) => {
				try {
					const dataSet = parseDicomBuffer(e.target!.result as ArrayBuffer);
					const row = dicomToRow(dataSet);
					if (!Object.keys(row).length) {
						fail("No readable DICOM tags found in this file");
						return;
					}
					emit([row], file.name.replace(/\.dcm$/i, ""), file, "dicom");
				} catch {
					fail("Failed to parse DICOM file — is it a valid .dcm?");
				}
			};
			reader.readAsArrayBuffer(file);
			return;
		}

		if (type === "excel") {
			reader.onload = (e) => {
				try {
					const data = new Uint8Array(e.target!.result as ArrayBuffer);
					const wb = XLSX.read(data, { type: "array" });
					if (!wb.SheetNames.length) { fail("Excel file has no sheets"); return; }
					processExcelWorkbook(wb, file);
				} catch {
					fail("Failed to parse Excel file");
				}
			};
			reader.readAsArrayBuffer(file);
			return;
		}

		if (type === "json") {
			reader.onload = (e) => {
				try {
					const raw = JSON.parse(e.target!.result as string);
					const rows = flattenJson(raw, sampleOfFolder);
					if (!rows) {
						fail(
							"JSON must be an array of objects, or an object containing an array of objects."
						);
						return;
					}
					emit(rows, file.name.replace(/\.json$/i, ""), file, "json");
				} catch {
					fail("Invalid JSON file");
				}
			};
			reader.readAsText(file);
		}
	};

	const onInputChange = (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (file) processFile(file);
		e.target.value = "";
	};

	const onDrop = (e: DragEvent<HTMLDivElement>) => {
		e.preventDefault();
		setDragOver(false);
		const file = e.dataTransfer.files?.[0];
		if (file) processFile(file);
	};

	const borderColor = dragOver
		? isDark ? "#2dd4a7" : "#4f46e5"
		: isDark ? "rgba(45,212,167,0.35)" : "#ccc";

	if (variant === "button") {
		// Button last, everything else above it: the caller lines this card's
		// button up with its neighbours' on one row, which only holds if
		// nothing is rendered underneath it.
		return (
			<Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
				{parsingName && (
					<Alert severity="info" icon={<CircularProgress size={16} thickness={5} />}>
						<Typography variant="body2" fontWeight={500}>
							Reading {parsingName}…
						</Typography>
						<Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
							Large files take a few seconds.
						</Typography>
					</Alert>
				)}

				{loadedFile && (
					<Alert severity="success">
						<Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
							<Typography variant="body2" fontWeight={500}>
								{loadedFile.name}
							</Typography>
							<Chip
								label={LABEL[loadedFile.type]}
								size="small"
								color={COLOR[loadedFile.type]}
								sx={{ height: 18, fontSize: "0.65rem" }}
							/>
						</Box>
						<Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
							{sampleOfFolder
								? "Only this one file's columns were read; every file in your cloud folder is run with the configuration you build from it. Your real data stays in cloud storage."
								: "Only the column names were read. Your real data stays in cloud storage."}
						</Typography>
					</Alert>
				)}

				{sheetCount > 1 && (
					<Typography variant="caption" color="text.secondary">
						{sheetCount} sheets found — all loaded; browse each in the preview below.
					</Typography>
				)}

				{error && <Alert severity="error">{error}</Alert>}

				<Typography variant="caption" color="text.secondary">
					{describeFormats(allowedFormats)}
				</Typography>

				<Button
					variant="contained"
					component="label"
					className="wizard-cta-btn"
					startIcon={
						parsingName ? (
							<CircularProgress size={16} thickness={5} color="inherit" />
						) : (
							<CloudUploadIcon />
						)
					}
					disabled={Boolean(parsingName)}
					onClick={onPick}
				>
					{parsingName ? "Reading…" : sampleOfFolder ? "Upload one file as sample" : "Upload sample"}
					<input
						ref={inputRef}
						type="file"
						accept={accepted}
						hidden
						onChange={onInputChange}
					/>
				</Button>
			</Box>
		);
	}

	return (
		<Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
			<Box
				onClick={() => { if (!parsingName) inputRef.current?.click(); }}
				onDragOver={(e) => { e.preventDefault(); if (!parsingName) setDragOver(true); }}
				onDragLeave={() => setDragOver(false)}
				onDrop={(e) => { if (parsingName) { e.preventDefault(); return; } onDrop(e); }}
				sx={{
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					gap: 1.5,
					p: 3,
					border: `2px dashed ${borderColor}`,
					borderRadius: 2,
					bgcolor: dragOver
						? (isDark ? "rgba(45,212,167,0.08)" : "rgba(79,70,229,0.04)")
						: (isDark ? "rgba(18,25,38,0.7)" : "#f9f9f9"),
					cursor: parsingName ? "progress" : "pointer",
					transition: "border-color 0.18s, background-color 0.18s",
					"&:hover": {
						borderColor: isDark ? "#2dd4a7" : "#4f46e5",
						bgcolor: isDark ? "rgba(45,212,167,0.06)" : "rgba(79,70,229,0.02)",
					},
				}}
			>
				{parsingName ? (
					<>
						<CircularProgress size={36} thickness={4} />
						<Typography variant="body2" fontWeight={500}>
							Reading {parsingName}…
						</Typography>
						<Typography variant="caption" color="text.secondary">
							Large files take a few seconds.
						</Typography>
					</>
				) : loadedFile ? (
					<>
						<InsertDriveFileIcon sx={{ fontSize: 36, color: isDark ? "#2dd4a7" : "#4f46e5" }} />
						<Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
							<Typography variant="body2" fontWeight={500}>
								{loadedFile.name}
							</Typography>
							<Chip
								label={LABEL[loadedFile.type]}
								size="small"
								color={COLOR[loadedFile.type]}
								sx={{ height: 18, fontSize: "0.65rem" }}
							/>
						</Box>
						<Typography variant="caption" color="text.secondary">
							Click or drop to replace
						</Typography>
					</>
				) : (
					<>
						<UploadFileIcon sx={{ fontSize: 48, color: isDark ? "#2dd4a7" : "#666" }} />
						<Typography variant="h6" sx={{ color: isDark ? "#dde6f0" : "inherit" }}>
							Upload a sample
						</Typography>
						<Typography variant="caption" color="text.secondary">
							{describeFormats(allowedFormats)} — drag & drop or click
						</Typography>
						<Typography variant="caption" color="text.secondary">
							Only the column names are read here. Your real data stays in cloud storage.
						</Typography>
					</>
				)}
				<input ref={inputRef} type="file" accept={accepted} hidden onChange={onInputChange} />
			</Box>

			{/* Multi-sheet Excel — all sheets are loaded together; browse them in the preview below. */}
			{sheetCount > 1 && (
				<Typography variant="caption" color="text.secondary">
					{sheetCount} sheets found — all loaded; browse each in the preview below.
				</Typography>
			)}

			{error && <Alert severity="error">{error}</Alert>}
		</Box>
	);
};

export default FileUploader;

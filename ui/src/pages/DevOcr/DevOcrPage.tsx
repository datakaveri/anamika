/**
 * Document OCR + PII redaction (developer mode only, /dev/ocr).
 *
 * Sends each file to the OCR service (src/utils/ocrRedact.ts), one at a time
 * because the service is single-threaded, and shows per file: the original and
 * masked pages side by side, the detected PII, and the text. Everything stays in
 * this browser tab; downloads are built here (redacted PDF from the masked page
 * images, redacted text, detections JSON).
 */
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
	Alert,
	Box,
	Button,
	CardHeader,
	Chip,
	CircularProgress,
	Divider,
	IconButton,
	LinearProgress,
	List,
	ListItemButton,
	ListItemIcon,
	ListItemText,
	Paper,
	Tab,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	Tabs,
	ToggleButton,
	ToggleButtonGroup,
	Tooltip,
	Typography,
} from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import {
	CloudUpload as CloudUploadIcon,
	PlayArrow as PlayArrowIcon,
	Stop as StopIcon,
	DeleteOutline as DeleteOutlineIcon,
	ClearAll as ClearAllIcon,
	PictureAsPdf as PictureAsPdfIcon,
	Description as DescriptionIcon,
	Image as ImageIcon,
	Download as DownloadIcon,
	ContentCopy as ContentCopyIcon,
	CheckCircle as CheckCircleIcon,
	ErrorOutline as ErrorOutlineIcon,
	Schedule as ScheduleIcon,
	WarningAmber as WarningAmberIcon,
	Lock as LockIcon,
	DocumentScanner as DocumentScannerIcon,
	VisibilityOff as VisibilityOffIcon,
	FolderOpen as FolderOpenIcon,
	TableChart as TableChartIcon,
	SaveAlt as SaveAltIcon,
	UploadFile as UploadFileIcon,
	EditNote as EditNoteIcon,
} from "@mui/icons-material";
import ParticleNetwork from "@/components/ReusableComponents/ParticleNetwork/ParticleNetwork";
import { panelSurfaceSx } from "@/components/pages/OptionPage/optionPage.styles";
import { getOcrKey, useDevMode } from "@/utils/devMode";
import { OCR_NEEDS_KEY } from "@/environments/environments";
import { jpegsToPdf } from "@/utils/jpegsToPdf";
import {
	OCR_ACCEPT,
	OCR_KEY_MESSAGE,
	OCR_MAX_BYTES,
	READERS,
	Reader,
	isManual,
	OcrResult,
	collectDroppedFiles,
	dataUrlBytes,
	downloadBlob,
	isDocx,
	pingOcr,
	runOcr,
	stem,
} from "@/utils/ocrRedact";
import {
	ManualBox,
	SessionEntry,
	burnBoxes,
	parseSession,
	piiCsv,
	piiRows,
	redactedText,
	sessionJson,
	stillVisible,
} from "@/utils/manualRedact";
import { zipStore } from "@/utils/zipStore";
import { LOCAL_ACCEPT, LOCAL_MAX_BYTES, isLocalType, localPages } from "@/utils/localPages";
import PagePanel from "./PagePanel";

type Status = "queued" | "running" | "done" | "error";

interface Item {
	id: string;
	file: File;
	engine: Reader;
	/** Manual files while their pages are being drawn: "3/12". */
	progress?: string;
	status: Status;
	result?: OcrResult;
	error?: string;
	startedAt?: number;
	seconds?: number;
	/** Manual redaction boxes drawn on the redacted pages (see PagePanel). */
	manual?: ManualBox[];
	/** Original size, for items restored from a session file (their File is a stub). */
	bytes?: number;
}

const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const fmtSecs = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`);

const fileIcon = (name: string) =>
	/\.pdf$/i.test(name) ? <PictureAsPdfIcon fontSize="small" /> : /\.docx$/i.test(name) ? <DescriptionIcon fontSize="small" /> : <ImageIcon fontSize="small" />;

const LABEL_COLORS: Record<string, "primary" | "secondary" | "error" | "warning" | "info" | "success"> = {
	PERSON: "primary",
	PHONE: "secondary",
	AADHAAR: "error",
	PAN: "warning",
	EMAIL: "info",
};
const labelColor = (label: string) => LABEL_COLORS[label.toUpperCase()] ?? "info";

/** The redacted document of one finished item: the service's DOCX, or a PDF of the masked pages. */
async function redactedFile(item: Item): Promise<{ blob: Blob; name: string }> {
	const r = item.result!;
	if (isDocx(r)) {
		const bin = atob(r.docx!);
		const u = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
		return {
			blob: new Blob([u], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
			name: r.filename || `${stem(item.file.name)}_redacted.docx`,
		};
	}
	// Manual boxes are burnt into the page pixels first, so the PDF holds no trace of what they cover.
	const pages = await Promise.all(
		r.pages.map((p, i) => burnBoxes(p.masked, (item.manual ?? []).filter((b) => b.page === i + 1))),
	);
	return { blob: jpegsToPdf(pages.map(dataUrlBytes)), name: `${stem(item.file.name)}_redacted.pdf` };
}

async function downloadRedacted(item: Item) {
	const { blob, name } = await redactedFile(item);
	downloadBlob(blob, name);
}

const itemPiiRows = (it: Item) => piiRows(it.result!, it.manual).map((r) => ({ ...r, file: it.file.name }));

function downloadPiiList(items: Item[], filename: string) {
	downloadBlob(new Blob([piiCsv(items.flatMap(itemPiiRows))], { type: "text/csv;charset=utf-8" }), filename);
}

// Same shell as the wizard pages (components/pages/index.tsx): .app-shell gives the
// page background in both themes and the offset under the fixed navbar, the
// particle network sits behind, and the content slides up on entry.
const CONTENT_SX = {
	width: "min(1600px, 94%)",
	mx: "auto",
	position: "relative",
	zIndex: 1,
	animation: "page-slide-up 0.35s cubic-bezier(0.16, 1, 0.3, 1)",
} as const;

const Shell = ({ children }: { children: ReactNode }) => (
	<div className="app-shell">
		<ParticleNetwork />
		<Box sx={CONTENT_SX}>{children}</Box>
	</div>
);

const STEPS = [
	{ icon: <CloudUploadIcon />, title: "Upload", text: "Scanned letters, forms or photos: PDF, image or Word." },
	{ icon: <DocumentScannerIcon />, title: "Read", text: "Printed and handwritten Hindi and English are read page by page." },
	{ icon: <VisibilityOffIcon />, title: "Redact", text: "Names, phone, Aadhaar and PAN numbers are blacked out on the page." },
];

const redactedTextOf = (it: Item) => redactedText(it.result!, it.manual);

const DevOcrPage = () => {
	const theme = useTheme();
	const navigate = useNavigate();
	const devMode = useDevMode();
	const isDark = theme.palette.mode === "dark";
	const surface = panelSurfaceSx(isDark);

	const [engine, setEngine] = useState<Reader>("paddle");
	const [items, setItems] = useState<Item[]>([]);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [running, setRunning] = useState(false);
	const [online, setOnline] = useState<boolean | null>(null);
	const [dragOver, setDragOver] = useState(false);
	const [rejected, setRejected] = useState<string[]>([]);
	const [tab, setTab] = useState(0);
	const [page, setPage] = useState(1);
	const [textView, setTextView] = useState<"redacted" | "original">("redacted");
	const [copied, setCopied] = useState(false);
	const [, setTick] = useState(0);
	// Results that exist only in this tab: set when a file finishes or a manual box
	// changes, cleared by saving a session or downloading everything.
	const [dirty, setDirty] = useState(false);
	// The current Run press: files finished in it and the seconds of the ones that
	// succeeded, for "File 4 of 20 · about 12 min left".
	const [batch, setBatch] = useState({ finished: 0, ok: 0, okSecs: 0 });
	const [zipping, setZipping] = useState(false);

	const itemsRef = useRef<Item[]>([]);
	itemsRef.current = items;
	const abortRef = useRef<AbortController | null>(null);
	// Manual files are opened here, one at a time, outside the OCR queue.
	const localBusy = useRef(false);
	const localAbortRef = useRef<AbortController | null>(null);
	const stopRef = useRef(false);
	const inputRef = useRef<HTMLInputElement>(null);
	const folderRef = useRef<HTMLInputElement>(null);

	// Service status, rechecked every 30 s while the page is open and idle.
	useEffect(() => {
		const ctl = new AbortController();
		const check = () => pingOcr(ctl.signal).then((ok) => !ctl.signal.aborted && setOnline(ok));
		check();
		const id = setInterval(() => !running && check(), 30_000);
		return () => {
			ctl.abort();
			clearInterval(id);
		};
	}, [running]);

	// Elapsed-time display for the file being processed.
	useEffect(() => {
		if (!running) return;
		const id = setInterval(() => setTick((t) => t + 1), 1000);
		return () => clearInterval(id);
	}, [running]);

	useEffect(
		() => () => {
			abortRef.current?.abort();
			localAbortRef.current?.abort();
		},
		[],
	);

	// Results live only in this tab, so a reload or closed tab loses them. The
	// browser shows its own generic "Leave site?" prompt; the text is not ours to set.
	// In-app links are not covered: this app uses <BrowserRouter>, which has no blocker.
	useEffect(() => {
		if (!dirty && !running) return;
		const warn = (e: BeforeUnloadEvent) => {
			e.preventDefault();
			e.returnValue = "";
		};
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty, running]);

	useEffect(() => {
		if (!copied) return;
		const id = setTimeout(() => setCopied(false), 2000);
		return () => clearTimeout(id);
	}, [copied]);

	const update = (id: string, patch: Partial<Item>) =>
		setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

	// fromFolder: a picked or dropped folder holds other files too, so those are
	// skipped quietly (one summary line) instead of listed one by one; documents
	// are queued in name order.
	const addFiles = useCallback(
		(files: FileList | File[], fromFolder = false) => {
			const ok: Item[] = [];
			const bad: string[] = [];
			let skipped = 0;
			const list = Array.from(files).filter((f) => !f.name.startsWith("."));
			if (fromFolder) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
			for (const f of list) {
				const ext = f.name.slice(f.name.lastIndexOf(".")).toLowerCase();
				const manual = isManual(engine);
				if (!OCR_ACCEPT.split(",").includes(ext)) {
					if (fromFolder) skipped++;
					else bad.push(`${f.name}: unsupported type`);
				} else if (manual && !isLocalType(f.name)) {
					if (fromFolder) skipped++;
					else bad.push(`${f.name}: manual mode opens PDF and images (PNG, JPEG, WebP, BMP). Pick a text reader for Word or TIFF.`);
				} else if (f.size > (manual ? LOCAL_MAX_BYTES : OCR_MAX_BYTES))
					bad.push(`${f.name}: larger than ${(manual ? LOCAL_MAX_BYTES : OCR_MAX_BYTES) / 1024 / 1024} MB`);
				else ok.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file: f, engine, status: "queued" });
			}
			const kinds = isManual(engine) ? "PDF or image" : "PDF, image or Word";
			if (fromFolder && !ok.length) bad.push(`No ${kinds} files in that folder`);
			if (skipped) bad.push(`${skipped} other file(s) in the folder skipped (not ${kinds})`);
			setRejected(bad);
			setItems((prev) => [...prev, ...ok]);
			if (ok.length && !selectedId) setSelectedId(ok[0].id);
		},
		[engine, selectedId],
	);

	const runQueue = async () => {
		setRunning(true);
		setBatch({ finished: 0, ok: 0, okSecs: 0 });
		stopRef.current = false;
		for (;;) {
			const next = itemsRef.current.find((it) => it.status === "queued" && !isManual(it.engine));
			if (!next || stopRef.current) break;
			const ctl = new AbortController();
			abortRef.current = ctl;
			const t0 = Date.now();
			update(next.id, { status: "running", startedAt: t0, error: undefined });
			setSelectedId((cur) => cur ?? next.id);
			try {
				const result = await runOcr(next.file, next.engine as Exclude<Reader, "manual">, ctl.signal);
				const seconds = Math.round((Date.now() - t0) / 1000);
				update(next.id, { status: "done", result, seconds });
				setDirty(true);
				setBatch((b) => ({ finished: b.finished + 1, ok: b.ok + 1, okSecs: b.okSecs + seconds }));
			} catch (e) {
				const aborted = (e as Error).name === "AbortError";
				update(next.id, aborted ? { status: "queued", startedAt: undefined } : { status: "error", error: (e as Error).message });
				if (aborted) break;
				setBatch((b) => ({ ...b, finished: b.finished + 1 }));
			}
		}
		abortRef.current = null;
		setRunning(false);
	};

	// Manual files open as soon as they are added: their pages are drawn in this
	// browser, so there is no service to wait for and nothing to press Run for.
	// One at a time, so a long PDF does not hold several files' pages in memory at once.
	useEffect(() => {
		if (localBusy.current) return;
		const next = items.find((it) => it.status === "queued" && isManual(it.engine));
		if (!next) return;
		localBusy.current = true;
		const ctl = new AbortController();
		localAbortRef.current = ctl;
		const t0 = Date.now();
		update(next.id, { status: "running", startedAt: t0, error: undefined, progress: undefined });
		setSelectedId((cur) => cur ?? next.id);
		localPages(next.file, ctl.signal, (done, total) => update(next.id, { progress: `${done}/${total}` }))
			.then(
				(result): Partial<Item> => {
					setDirty(true);
					return { status: "done", result, seconds: Math.round((Date.now() - t0) / 1000), progress: undefined };
				},
				(e): Partial<Item> => ({ status: "error", error: (e as Error).message, progress: undefined }),
			)
			.then((patch) => {
				// Cleared before the update, whose re-render starts the next file.
				localBusy.current = false;
				localAbortRef.current = null;
				update(next.id, patch);
			});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [items]);

	const stop = () => {
		stopRef.current = true;
		abortRef.current?.abort();
	};

	const retry = (id: string) => {
		const it = items.find((x) => x.id === id);
		const keep = isManual(engine) && it && !isLocalType(it.file.name);
		update(id, { status: "queued", error: undefined, engine: keep ? it.engine : engine });
	};

	// Removing the open file moves the view to its neighbour instead of back to
	// the empty "How it works" panel while other files are still listed.
	const remove = (id: string) => {
		const idx = items.findIndex((it) => it.id === id);
		const rest = items.filter((it) => it.id !== id);
		setItems(rest);
		if (selectedId === id) setSelectedId(rest[Math.min(idx, rest.length - 1)]?.id ?? null);
	};

	// The engine applies to everything not yet started, not just files added later.
	// Manual mode cannot open Word or TIFF, so those keep their text reader.
	const changeEngine = (v: Reader) => {
		setEngine(v);
		setItems((prev) =>
			prev.map((it) => (it.status === "queued" && (!isManual(v) || isLocalType(it.file.name)) ? { ...it, engine: v } : it)),
		);
	};

	const clearAll = () => {
		setItems([]);
		setSelectedId(null);
		setRejected([]);
		setDirty(false);
	};

	const selected = items.find((it) => it.id === selectedId) ?? null;
	const result = selected?.status === "done" ? selected.result! : null;

	useEffect(() => {
		setPage(1);
		setCopied(false);
	}, [selectedId]);

	const counts = useMemo(() => {
		const c = { queued: 0, running: 0, done: 0, error: 0 } as Record<Status, number>;
		items.forEach((it) => c[it.status]++);
		return c;
	}, [items]);
	// The OCR queue alone: manual files never wait for Run.
	const ocrQueued = items.filter((it) => it.status === "queued" && !isManual(it.engine)).length;
	const ocrRunning = items.filter((it) => it.status === "running" && !isManual(it.engine)).length;
	const doneItems = items.filter((it) => it.status === "done");
	const totalUnmasked = doneItems.reduce((n, it) => n + stillVisible(it.result!, it.manual).length, 0);
	const totalPages = doneItems.reduce((n, it) => n + (isDocx(it.result!) ? 0 : it.result!.pages.length), 0);
	const totalPii = doneItems.reduce((n, it) => n + it.result!.entities.length, 0);
	const totalManual = doneItems.reduce((n, it) => n + (it.manual?.length ?? 0), 0);

	// One zip instead of 2 files per document: a folder of 30 used to mean 61
	// downloads and the browser's "download multiple files?" prompt.
	const downloadAll = async () => {
		setZipping(true);
		try {
			const enc = new TextEncoder();
			const entries = [];
			for (const it of doneItems) {
				const doc = await redactedFile(it);
				entries.push({ name: doc.name, data: new Uint8Array(await doc.blob.arrayBuffer()) });
				if (!isManual(it.engine))
					entries.push({ name: `${stem(it.file.name)}_redacted.txt`, data: enc.encode(redactedTextOf(it)) });
			}
			entries.push({ name: "pii_list_all_files.csv", data: enc.encode(piiCsv(doneItems.flatMap(itemPiiRows))) });
			const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
			downloadBlob(zipStore(entries), `redacted_${stamp}.zip`);
			setDirty(false);
		} catch (e) {
			setRejected([`Could not build the download: ${(e as Error).message}`]);
		} finally {
			setZipping(false);
		}
	};

	// Session file: every finished result + its manual boxes, so work survives a
	// reload. Holds the original pages and values, so it is private.
	const saveSession = () => {
		const entries: SessionEntry[] = doneItems.map((it) => ({
			name: it.file.name,
			bytes: it.bytes ?? it.file.size,
			engine: it.engine,
			seconds: it.seconds,
			result: it.result!,
			manual: it.manual,
		}));
		const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
		downloadBlob(new Blob([sessionJson(entries)], { type: "application/json" }), `ocr_session_${stamp}.json`);
		setDirty(false);
	};

	const loadSession = () => {
		// Created on the fly (not a ref) so this page's hooks stay as they are.
		const input = document.createElement("input");
		input.type = "file";
		input.accept = ".json,application/json";
		input.onchange = async () => {
			const f = input.files?.[0];
			if (!f) return;
			try {
				const restored: Item[] = parseSession(await f.text()).map((e) => ({
					id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
					file: new File([], e.name),
					bytes: e.bytes,
					engine: e.engine,
					status: "done" as Status,
					result: e.result,
					seconds: e.seconds,
					manual: e.manual,
				}));
				setItems((prev) => [...prev, ...restored]);
				if (restored.length && !selectedId) setSelectedId(restored[0].id);
				setRejected([`Restored ${restored.length} file(s) from ${f.name}`]);
			} catch (err) {
				setRejected([`Could not load ${f.name}: ${(err as Error).message}`]);
			}
		};
		input.click();
	};

	if (!devMode) {
		return (
			<Shell>
				<CardHeader title="Document OCR" />
				<Paper elevation={0} sx={{ ...surface, p: 4, textAlign: "center" }}>
					<LockIcon color="disabled" sx={{ fontSize: 48, mb: 1 }} />
					<Typography variant="h6" gutterBottom>
						Developer mode is off
					</Typography>
					<Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
						Turn on Developer mode in Settings to use Document OCR.
					</Typography>
					<Button variant="contained" onClick={() => navigate("/")}>
						Go to home
					</Button>
				</Paper>
			</Shell>
		);
	}

	const statusChip = (it: Item) => {
		switch (it.status) {
			case "queued":
				return <Chip size="small" variant="outlined" icon={<ScheduleIcon />} label="Queued" />;
			case "running":
				return (
					<Chip
						size="small"
						color="info"
						variant="outlined"
						icon={<CircularProgress size={12} sx={{ ml: "6px !important" }} />}
						label={
							isManual(it.engine)
								? `Opening${it.progress ? ` ${it.progress}` : "…"}`
								: fmtSecs(Math.round((Date.now() - (it.startedAt ?? Date.now())) / 1000))
						}
					/>
				);
			case "done": {
				if (isManual(it.engine)) {
					const n = it.manual?.length ?? 0;
					return (
						<Tooltip title={n ? `${n} redaction box(es) drawn` : "No boxes drawn yet: nothing is hidden in this file"}>
							<Chip
								size="small"
								color={n ? "secondary" : "warning"}
								variant="outlined"
								icon={<EditNoteIcon />}
								label={`${n} box${n === 1 ? "" : "es"}`}
							/>
						</Tooltip>
					);
				}
				const miss = stillVisible(it.result!, it.manual).length;
				return miss ? (
					<Tooltip title={`${miss} detected value(s) not masked on the page`}>
						<Chip size="small" color="warning" variant="outlined" icon={<WarningAmberIcon />} label={`${it.result!.entities.length} PII`} />
					</Tooltip>
				) : (
					<Chip size="small" color="success" variant="outlined" icon={<CheckCircleIcon />} label={`${it.result!.entities.length} PII`} />
				);
			}
			default:
				return <Chip size="small" color="error" variant="outlined" icon={<ErrorOutlineIcon />} label="Failed" />;
		}
	};

	// Batch progress while running. Files left = the one running + the queue, so
	// files added mid-run count too. The estimate is per file, from this run's
	// finished files, so it appears after the first one and is only rough.
	const batchTotal = batch.finished + ocrRunning + ocrQueued;
	const runningItem = items.find((it) => it.status === "running" && !isManual(it.engine));
	const etaSecs = batch.ok
		? Math.max(
				0,
				Math.round(
					(batch.okSecs / batch.ok) * (ocrRunning + ocrQueued) -
						(runningItem?.startedAt ? (Date.now() - runningItem.startedAt) / 1000 : 0),
				),
			)
		: null;
	const etaText =
		etaSecs === null
			? "estimating time left…"
			: etaSecs < 60
				? "less than a minute left"
				: `about ${Math.round(etaSecs / 60)} min left`;

	const pageCount = result && !isDocx(result) ? result.pages.length : 0;
	// A manual file has pages and boxes only: no text, no detections, so no tabs.
	const manualSel = selected ? isManual(selected.engine) : false;
	const view = manualSel ? 0 : tab;
	const shownText = result ? (textView === "redacted" ? redactedTextOf(selected!) : result.text) : "";
	const missing = result ? stillVisible(result, selected!.manual) : [];
	const rows = result ? piiRows(result, selected!.manual) : [];

	return (
		<Shell>
			<CardHeader
				title={
					<Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
						Document OCR &amp; Redaction
						<Chip size="small" label="DEV" color="secondary" />
						<Chip
							size="small"
							variant="outlined"
							color={online ? "success" : online === false ? "error" : "default"}
							label={online ? "Service online" : online === false ? "Service offline" : "Checking service…"}
						/>
					</Box>
				}
				subheader="Read scanned and handwritten documents, find names, ID and contact numbers, and black them out."
			/>

			{online === false && (
				<Alert severity="error" sx={{ mb: 2 }}>
					{OCR_NEEDS_KEY && !getOcrKey()
						? OCR_KEY_MESSAGE
						: "The OCR service is not reachable. The OCRPipeline VM may be stopped (it shuts down daily at 20:00 IST)" +
							(OCR_NEEDS_KEY ? ", or the access key in Settings is wrong." : ".")}{" "}
						Manual mode (Text reader → Manual) works without it.
				</Alert>
			)}

			{doneItems.length > 0 && (
				<Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, 1fr)", md: `repeat(${totalManual ? 5 : 4}, 1fr)` }, gap: 2, mb: 2 }}>
					{[
						{ label: "Files done", value: `${counts.done}/${items.length}`, color: "primary.main" },
						{ label: "Pages read", value: totalPages, color: "primary.main" },
						{ label: "PII found", value: totalPii, color: "secondary.main" },
						{ label: "Not masked on page", value: totalUnmasked, color: totalUnmasked ? "warning.main" : "success.main" },
						...(totalManual ? [{ label: "Manual boxes", value: totalManual, color: "secondary.main" }] : []),
					].map((s) => (
						<Paper key={s.label} elevation={0} sx={{ ...surface, borderRadius: "16px", p: 2, borderTop: "3px solid", borderTopColor: s.color }}>
							<Typography variant="h5" sx={{ fontWeight: 700, color: s.color, lineHeight: 1.2 }}>
								{s.value}
							</Typography>
							<Typography variant="caption" color="text.secondary">
								{s.label}
							</Typography>
						</Paper>
					))}
				</Box>
			)}

			<Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "340px 1fr" }, gap: 2, alignItems: "start" }}>
				{/* ── Left: upload, engine, queue ── */}
				<Box sx={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
					<Paper elevation={0} sx={{ ...surface, p: 2.5 }}>
						<Box
							role="button"
							tabIndex={0}
							onClick={() => inputRef.current?.click()}
							onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
							onDragOver={(e) => {
								e.preventDefault();
								setDragOver(true);
							}}
							// dragleave also fires when the pointer moves onto the icon or text
							// inside the zone; only a move out of the zone itself counts.
							onDragLeave={(e) => {
								if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
							}}
							onDrop={(e) => {
								e.preventDefault();
								setDragOver(false);
								collectDroppedFiles(e.dataTransfer)
									.then(({ files, fromFolder }) => addFiles(files, fromFolder))
									.catch(() => setRejected(["Could not read the dropped folder"]));
							}}
							sx={{
								border: "2px dashed",
								borderColor: dragOver ? "primary.main" : "divider",
								bgcolor: dragOver ? alpha(theme.palette.primary.main, 0.06) : "transparent",
								borderRadius: "14px",
								p: 3,
								textAlign: "center",
								cursor: "pointer",
								transition: "border-color .15s, background-color .15s",
								"&:hover, &:focus-visible": { borderColor: "primary.main", outline: "none" },
							}}
						>
							<CloudUploadIcon color="primary" sx={{ fontSize: 40 }} />
							<Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
								Drop files or a folder
							</Typography>
							<Typography variant="body2" color="text.secondary">
								{isManual(engine)
									? `or click to choose files · PDF or image · up to ${LOCAL_MAX_BYTES / 1024 / 1024} MB each`
									: "or click to choose files · PDF, image or Word · up to 20 MB each"}
							</Typography>
						</Box>
						<Button
							fullWidth
							variant="outlined"
							size="small"
							startIcon={<FolderOpenIcon />}
							onClick={() => folderRef.current?.click()}
							sx={{ mt: 1.5 }}
						>
							Choose a folder
						</Button>
						<Button
							fullWidth
							size="small"
							startIcon={<UploadFileIcon />}
							disabled={running}
							onClick={loadSession}
							sx={{ mt: 0.5 }}
						>
							Load a saved session
						</Button>
						{/* Outside the drop zone: a programmatic .click() on an input bubbles, and
						    inside the zone it would also trigger the zone's own file picker. */}
						<input
							ref={inputRef}
							type="file"
							multiple
							accept={isManual(engine) ? LOCAL_ACCEPT : OCR_ACCEPT}
							hidden
							onChange={(e) => {
								if (e.target.files) addFiles(e.target.files);
								e.target.value = "";
							}}
						/>
						<input
							ref={folderRef}
							type="file"
							hidden
							// Folder picker (Chrome, Edge, Firefox, Safari). Not in React's
							// input typings, hence the spread.
							{...{ webkitdirectory: "", directory: "" }}
							onChange={(e) => {
								if (e.target.files) addFiles(e.target.files, true);
								e.target.value = "";
							}}
						/>
						{rejected.length > 0 && (
							<Alert severity="warning" sx={{ mt: 1.5 }} onClose={() => setRejected([])}>
								{rejected.map((r) => (
									<div key={r}>{r}</div>
								))}
							</Alert>
						)}

						<Typography variant="overline" color="text.secondary" sx={{ display: "block", mt: 2 }}>
							Text reader
						</Typography>
						<ToggleButtonGroup
							exclusive
							fullWidth
							size="small"
							color="primary"
							value={engine}
							onChange={(_, v) => v && changeEngine(v)}
							sx={{ "& .MuiToggleButton-root": { textTransform: "none" }, "& .MuiToggleButton-root:not(.Mui-selected)": { color: "text.secondary" } }}
						>
							{(Object.keys(READERS) as Reader[]).map((k) => (
								<ToggleButton key={k} value={k}>
									{READERS[k].label}
								</ToggleButton>
							))}
						</ToggleButtonGroup>
						<Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
							{READERS[engine].hint} Applies to files still waiting in the queue and any you add.
						</Typography>

						<Box sx={{ display: "flex", gap: 1, mt: 2 }}>
							{running ? (
								<Button fullWidth variant="outlined" color="error" startIcon={<StopIcon />} onClick={stop}>
									Stop
								</Button>
							) : (
								<Button
									fullWidth
									variant="contained"
									startIcon={<PlayArrowIcon />}
									disabled={!ocrQueued || online === false}
									onClick={runQueue}
								>
									{ocrQueued ? `Run ${ocrQueued} file${ocrQueued > 1 ? "s" : ""}` : "Run"}
								</Button>
							)}
						</Box>
						{running && batchTotal > 0 && (
							<Box sx={{ mt: 1.5 }} aria-live="polite">
								<Typography variant="body2" sx={{ fontWeight: 600 }}>
									File {Math.min(batch.finished + 1, batchTotal)} of {batchTotal} · {etaText}
								</Typography>
								<LinearProgress
									variant="determinate"
									value={(100 * batch.finished) / batchTotal}
									sx={{ mt: 0.75, height: 6, borderRadius: 3 }}
								/>
							</Box>
						)}
						<Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
							{isManual(engine) && !ocrQueued
								? "Manual files open as soon as they are added, in this browser: nothing to run, nothing uploaded. Results stay in this tab only."
								: "Files run one at a time, 10–40 s per page. Uploads are deleted from the server after each file; results stay in this tab only."}
						</Typography>
					</Paper>

					{items.length > 0 && (
						<Paper elevation={0} sx={{ ...surface, p: 0, overflow: "hidden" }}>
							<Box sx={{ px: 2, py: 1.5, display: "flex", alignItems: "center", gap: 1 }}>
								<Typography variant="subtitle2" sx={{ flexGrow: 1 }}>
									Files · {counts.done}/{items.length} done
								</Typography>
								<Tooltip title="Save session: all results and manual boxes in one file, to load again later (contains original pages: keep private)">
									<span>
										<IconButton size="small" aria-label="Save session" disabled={!doneItems.length} onClick={saveSession}>
											<SaveAltIcon fontSize="small" />
										</IconButton>
									</span>
								</Tooltip>
								<Tooltip title="Download all as one zip: every finished file's redacted document and text, plus one PII list for all files">
									<span>
										<IconButton size="small" aria-label="Download all as one zip" disabled={!doneItems.length || zipping} onClick={downloadAll}>
											{zipping ? <CircularProgress size={18} /> : <DownloadIcon fontSize="small" />}
										</IconButton>
									</span>
								</Tooltip>
								<Tooltip title="Clear list">
									<span>
										<IconButton size="small" aria-label="Clear list" disabled={running} onClick={clearAll}>
											<ClearAllIcon fontSize="small" />
										</IconButton>
									</span>
								</Tooltip>
							</Box>
							{running && (
								<LinearProgress
									variant="determinate"
									value={batchTotal ? (100 * batch.finished) / batchTotal : 0}
									sx={{ height: 3 }}
								/>
							)}
							<Divider />
							<List dense disablePadding sx={{ maxHeight: 460, overflowY: "auto" }}>
								{items.map((it) => (
									<ListItemButton
										key={it.id}
										selected={it.id === selectedId}
										onClick={() => setSelectedId(it.id)}
										sx={{ gap: 1, pr: 1 }}
									>
										<ListItemIcon sx={{ minWidth: 28 }}>{fileIcon(it.file.name)}</ListItemIcon>
										<ListItemText
											primary={it.file.name}
											secondary={`${fmtSize(it.bytes ?? it.file.size)} · ${READERS[it.engine].label}${
												it.status === "done" && !isDocx(it.result!) ? ` · ${it.result!.pages.length} p · ${fmtSecs(it.seconds ?? 0)}` : ""
											}`}
											primaryTypographyProps={{ noWrap: true, title: it.file.name, fontSize: 13 }}
											secondaryTypographyProps={{ noWrap: true, fontSize: 11 }}
											sx={{ minWidth: 0 }}
										/>
										{(it.manual?.length ?? 0) > 0 && (
											<Tooltip title={`${it.manual!.length} manual redaction box(es)`}>
												<EditNoteIcon fontSize="small" color="secondary" />
											</Tooltip>
										)}
										{statusChip(it)}
										{it.status !== "running" && (
											<IconButton
												size="small"
												edge="end"
												aria-label={`Remove ${it.file.name}`}
												onClick={(e) => {
													e.stopPropagation();
													remove(it.id);
												}}
											>
												<DeleteOutlineIcon fontSize="small" />
											</IconButton>
										)}
									</ListItemButton>
								))}
							</List>
							{totalUnmasked > 0 && (
								<Alert severity="warning" square sx={{ borderTop: 1, borderColor: "divider" }}>
									{totalUnmasked} detected value(s) across{" "}
									{doneItems.filter((it) => stillVisible(it.result!, it.manual).length).length} file(s) are still visible in the
									redacted pages. Open the file and draw a box over each.
								</Alert>
							)}
						</Paper>
					)}
				</Box>

				{/* ── Right: result of the selected file ── */}
				<Paper elevation={0} sx={{ ...surface, p: 0, minWidth: 0, overflow: "hidden" }}>
					{!selected ? (
						<Box sx={{ p: { xs: 3, md: 5 } }}>
							<Typography variant="overline" color="text.secondary">
								How it works
							</Typography>
							<Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" }, gap: 2, mt: 1 }}>
								{STEPS.map((step, i) => (
									<Box
										key={step.title}
										sx={{ p: 2.5, borderRadius: "14px", border: 1, borderColor: "divider", bgcolor: alpha(theme.palette.primary.main, isDark ? 0.06 : 0.03) }}
									>
										<Box
											sx={{
												width: 44,
												height: 44,
												borderRadius: "50%",
												display: "grid",
												placeItems: "center",
												mb: 1.5,
												color: "primary.main",
												bgcolor: alpha(theme.palette.primary.main, 0.12),
											}}
										>
											{step.icon}
										</Box>
										<Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
											{i + 1}. {step.title}
										</Typography>
										<Typography variant="body2" color="text.secondary">
											{step.text}
										</Typography>
									</Box>
								))}
							</Box>
							<Typography variant="body2" color="text.secondary" sx={{ mt: 3, textAlign: "center" }}>
								Add documents on the left, then press Run. Each file's pages, detected PII and text appear here. To
								continue earlier work, use “Load a saved session” on the left. To black out by hand without OCR, pick
								Manual under Text reader: PDFs and images open here straight away and never leave this browser.
							</Typography>
						</Box>
					) : (
						<>
							<Box sx={{ px: 2.5, pt: 2, pb: 1, display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
								<Box sx={{ flexGrow: 1, minWidth: 0 }}>
									<Typography variant="h6" noWrap title={selected.file.name}>
										{selected.file.name}
									</Typography>
									<Typography variant="body2" color="text.secondary">
										{selected.status === "done"
											? manualSel
												? `${pageCount} page${pageCount === 1 ? "" : "s"} · ${selected.manual?.length ?? 0} box${selected.manual?.length === 1 ? "" : "es"} · Manual, nothing detected`
												: `${isDocx(result!) ? "Word document" : `${pageCount} page${pageCount === 1 ? "" : "s"}`} · ${result!.entities.length} detected${selected.manual?.length ? ` · ${selected.manual.length} manual` : ""} · ${fmtSecs(selected.seconds ?? 0)} · ${READERS[selected.engine].label}`
											: selected.status === "running"
												? manualSel
													? "Opening pages…"
													: "Processing…"
												: selected.status === "queued"
													? "Waiting to run"
													: "Failed"}
									</Typography>
								</Box>
								{result && (
									<Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
										<Button variant="contained" size="small" startIcon={<DownloadIcon />} onClick={() => downloadRedacted(selected)}>
											Redacted {isDocx(result) ? "DOCX" : "PDF"}
										</Button>
										{!manualSel && (
											<>
												<Button
													variant="outlined"
													size="small"
													onClick={() =>
														downloadBlob(
															new Blob([redactedTextOf(selected)], { type: "text/plain;charset=utf-8" }),
															`${stem(selected.file.name)}_redacted.txt`,
														)
													}
												>
													Redacted text
												</Button>
												<Tooltip describeChild title="Type, value, page and whether it is masked. Holds the original values: keep private.">
													<Button
														variant="outlined"
														size="small"
														startIcon={<TableChartIcon />}
														onClick={() => downloadPiiList([selected], `${stem(selected.file.name)}_pii_list.csv`)}
													>
														PII list
													</Button>
												</Tooltip>
											</>
										)}
									</Box>
								)}
							</Box>

							{selected.status === "running" && (
								<Box sx={{ px: 2.5, pb: 3 }}>
									<LinearProgress />
									<Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
										{manualSel
											? `Opening the pages in this browser${selected.progress ? ` (${selected.progress})` : ""}. Nothing is uploaded.`
											: "Reading pages and finding personal details. A page takes 10–40 seconds."}
									</Typography>
								</Box>
							)}
							{selected.status === "queued" && (
								<Alert severity="info" sx={{ mx: 2.5, mb: 2.5 }}>
									Queued. Press Run to start.
								</Alert>
							)}
							{selected.status === "error" && (
								<Alert
									severity="error"
									sx={{ mx: 2.5, mb: 2.5 }}
									action={
										<Button color="inherit" size="small" disabled={running} onClick={() => retry(selected.id)}>
											Retry
										</Button>
									}
								>
									{selected.error}
								</Alert>
							)}

							{result && (
								<>
									{missing.length > 0 && (
										<Alert severity="warning" sx={{ mx: 2.5, mb: 1.5 }}>
											{missing.length} detected value(s) could not be placed on the page and are <b>not blacked out</b> in
											the redacted pages: {missing.map((e) => `"${e.text}" (p${e.page})`).join(", ")}. Use “Draw redaction box”
											on that page to cover them.
										</Alert>
									)}
									{result.warnings && result.warnings.length > 0 && (
										<Alert severity="info" sx={{ mx: 2.5, mb: 1.5 }}>
											{result.warnings.join(" · ")}
										</Alert>
									)}
									{!manualSel && (
										<Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ px: 1.5, borderBottom: 1, borderColor: "divider" }}>
											<Tab label={isDocx(result) ? "Images" : "Pages"} />
											<Tab label={`Detected PII (${rows.length})`} />
											<Tab label="Text" />
										</Tabs>
									)}

									<Box sx={{ p: 2.5 }}>
										{view === 0 &&
											(isDocx(result) ? (
												<Box>
													{(result.images ?? []).length ? (
														result.images!.map((im, i) => (
															<Typography key={i} variant="body2">
																{im.part || im.target}: {im.action}
															</Typography>
														))
													) : (
														<Typography variant="body2" color="text.secondary">
															No images in this document. The Word file itself is redacted (names → [PERSON] etc.).
														</Typography>
													)}
												</Box>
											) : (
												<PagePanel
													itemId={selected.id}
													result={result}
													page={page}
													setPage={setPage}
													manual={selected.manual ?? []}
													onManualChange={(manual) => {
														update(selected.id, { manual });
														setDirty(true);
													}}
													labelColor={labelColor}
													engine={selected.engine}
												/>
											))}

										{view === 1 &&
											(rows.length ? (
												<Table size="small">
													<TableHead>
														<TableRow>
															<TableCell>Type</TableCell>
															<TableCell>Value</TableCell>
															<TableCell>{isDocx(result) ? "Where" : "Page"}</TableCell>
															<TableCell>Masked</TableCell>
														</TableRow>
													</TableHead>
													<TableBody>
														{rows.map((r, i) => (
															<TableRow
																key={i}
																hover
																tabIndex={!isDocx(result) && r.page ? 0 : undefined}
																sx={{ cursor: isDocx(result) || !r.page ? "default" : "pointer" }}
																onClick={() => {
																	if (!isDocx(result) && r.page) {
																		setPage(r.page);
																		setTab(0);
																	}
																}}
																onKeyDown={(e) => {
																	if (e.key === "Enter" && !isDocx(result) && r.page) {
																		setPage(r.page);
																		setTab(0);
																	}
																}}
															>
																<TableCell>
																	<Chip size="small" color={labelColor(r.label)} label={r.label} />
																</TableCell>
																<TableCell sx={{ wordBreak: "break-word" }}>{r.text}</TableCell>
																<TableCell>{isDocx(result) ? r.where : r.page}</TableCell>
																<TableCell>
																	{r.masked === "Yes" ? (
																		<CheckCircleIcon fontSize="small" color="success" />
																	) : r.masked === "Manually redacted" ? (
																		<Chip size="small" color="secondary" variant="outlined" label="Manually redacted" />
																	) : (
																		<Chip size="small" color="warning" variant="outlined" label="Not on page" />
																	)}
																</TableCell>
															</TableRow>
														))}
													</TableBody>
												</Table>
											) : (
												<Typography variant="body2" color="text.secondary">
													No personal details detected.
												</Typography>
											))}

										{view === 2 && (
											<>
												<Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
													{!isDocx(result) && (
														<ToggleButtonGroup
															exclusive
															size="small"
															color="primary"
															value={textView}
															onChange={(_, v) => v && setTextView(v)}
															sx={{ "& .MuiToggleButton-root": { textTransform: "none" } }}
														>
															<ToggleButton value="redacted">Redacted</ToggleButton>
															<ToggleButton value="original">Original</ToggleButton>
														</ToggleButtonGroup>
													)}
													<Box sx={{ flexGrow: 1 }} />
													<Button
														size="small"
														startIcon={<ContentCopyIcon fontSize="small" />}
														onClick={() => navigator.clipboard.writeText(shownText).then(() => setCopied(true))}
													>
														{copied ? "Copied" : "Copy"}
													</Button>
												</Box>
												{textView === "original" && !isDocx(result) && (
													<Alert severity="warning" sx={{ mb: 1.5 }}>
														Original text contains the personal details. Do not share it.
													</Alert>
												)}
												<Box
													component="pre"
													sx={{
														m: 0,
														p: 2,
														maxHeight: 620,
														overflow: "auto",
														whiteSpace: "pre-wrap",
														wordBreak: "break-word",
														fontFamily: "'JetBrains Mono', ui-monospace, monospace",
														fontSize: 13,
														lineHeight: 1.6,
														borderRadius: "12px",
														border: 1,
														borderColor: "divider",
														bgcolor: isDark ? alpha("#000", 0.25) : alpha(theme.palette.primary.main, 0.03),
													}}
												>
													{shownText || "(no text)"}
												</Box>
											</>
										)}
									</Box>
								</>
							)}
						</>
					)}
				</Paper>
			</Box>
		</Shell>
	);
};

export default DevOcrPage;

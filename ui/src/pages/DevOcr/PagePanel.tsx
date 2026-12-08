/**
 * One page of an OCR result: original vs redacted, plus manual redaction.
 *
 * "Draw redaction box" lets the user drag black boxes onto the redacted page
 * for anything the service missed. Each box says what it hides: one of the
 * detections the service could not place on this page, or something else
 * (type + the text in the box). Boxes are kept on the file's item by the
 * parent (onManualChange) so they survive switching files and pages, and are
 * burnt into the page before any redacted PDF is built.
 *
 * Manual mode (engine "manual"): the pages were drawn in this browser and
 * nothing was read, so there is nothing to link a box to and the text under a
 * box is never read either (that would send a crop of the page to the OCR
 * service). The user types what a box hides, if they want to.
 */
import { useEffect, useRef, useState } from "react";
import {
	Alert,
	Box,
	Button,
	Chip,
	CircularProgress,
	IconButton,
	InputAdornment,
	MenuItem,
	Pagination,
	TextField,
	ToggleButton,
	Tooltip,
	Typography,
} from "@mui/material";
import {
	AutoFixHigh as AutoFixHighIcon,
	CropFree as CropFreeIcon,
	DeleteOutline as DeleteOutlineIcon,
	Undo as UndoIcon,
} from "@mui/icons-material";
import ImageCompare from "@/components/ReusableComponents/ImageCompare/ImageCompare";
import { OcrResult, Reader, runOcr } from "@/utils/ocrRedact";
import { MANUAL_LABELS, ManualBox, burnBoxes, cleanCropText, cropForOcr, stillVisible } from "@/utils/manualRedact";

type ChipColor = "primary" | "secondary" | "error" | "warning" | "info" | "success";

interface Props {
	itemId: string;
	result: OcrResult;
	page: number;
	setPage: (p: number) => void;
	manual: ManualBox[];
	onManualChange: (boxes: ManualBox[]) => void;
	labelColor: (label: string) => ChipColor;
	/** Reader used for this file; also reads the text under a manual box, except in manual mode. */
	engine: Reader;
}

const OTHER = -1;

const PagePanel = ({ itemId, result, page, setPage, manual, onManualChange, labelColor, engine }: Props) => {
	const manualOnly = engine === "manual";
	// In manual mode drawing is the whole point, so it starts switched on.
	const [drawing, setDrawing] = useState(manualOnly);
	useEffect(() => setDrawing(manualOnly), [itemId, manualOnly]);
	// Boxes whose text is being read by the OCR service, and read errors, by box id.
	const [reading, setReading] = useState<Record<string, boolean>>({});
	const [readError, setReadError] = useState<Record<string, string>>({});
	// Latest boxes, for results that arrive after other boxes were added or edited.
	const manualRef = useRef(manual);
	manualRef.current = manual;
	const [composite, setComposite] = useState<string | null>(null);

	const masked = result.pages[page - 1]?.masked ?? null;
	const onPage = manual.filter((b) => b.page === page);
	const pageEntities = result.entities.map((e, index) => ({ ...e, index })).filter((e) => e.page === page);
	// Detections on this page still visible, plus the ones each box already covers
	// (so a box's own choice stays selectable in its dropdown).
	const open = stillVisible(result, manual).filter((e) => e.page === page);
	const coveredBy = new Map(manual.filter((b) => b.covers !== undefined).map((b) => [b.covers as number, b]));

	// Redacted image with this page's boxes burnt in, rebuilt when boxes change.
	const boxKey = JSON.stringify(onPage.map((b) => [b.x, b.y, b.w, b.h]));
	useEffect(() => {
		let live = true;
		if (!masked) return;
		burnBoxes(masked, onPage).then((u) => live && setComposite(u));
		return () => {
			live = false;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [masked, boxKey]);

	const setBox = (id: string, patch: Partial<ManualBox>) =>
		onManualChange(manual.map((b) => (b.id === id ? { ...b, ...patch } : b)));

	// Fill "Text in the box" by reading that area of the original page with the
	// same OCR service (a few seconds; it waits if the service is busy). Typed
	// text is never overwritten unless `force` (the "Read again" button).
	const readBox = async (b: ManualBox, force = false) => {
		// Manual files never leave the browser, not even a crop of one.
		if (engine === "manual") return;
		const original = result.pages[b.page - 1]?.original;
		if (!original) return;
		setReading((r) => ({ ...r, [b.id]: true }));
		setReadError((r) => ({ ...r, [b.id]: "" }));
		try {
			const r = await runOcr(await cropForOcr(original, b), engine);
			const text = cleanCropText(r.text);
			if (!text) setReadError((e) => ({ ...e, [b.id]: "No text found in the box. Type it if needed." }));
			onManualChange(
				manualRef.current.map((x) =>
					x.id === b.id && x.covers === undefined && (force || !x.text.trim()) && text
						? { ...x, text, label: r.entities[0]?.label ?? x.label }
						: x,
				),
			);
		} catch (e) {
			setReadError((r) => ({ ...r, [b.id]: `Could not read the text: ${(e as Error).message}` }));
		} finally {
			setReading((r) => ({ ...r, [b.id]: false }));
		}
	};

	const addBox = (r: { x: number; y: number; w: number; h: number }) => {
		const first = open[0];
		const box: ManualBox = {
			id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
			page,
			...r,
			// Most boxes are drawn for a name the service found but could not place,
			// so link the first such one; the dropdown changes it.
			covers: first?.index,
			label: first?.label ?? "OTHER",
			text: "",
		};
		onManualChange([...manual, box]);
		if (box.covers === undefined && !manualOnly) readBox(box); // nothing to link: read what is under it
	};

	const undo = () => {
		const last = [...manual].reverse().find((b) => b.page === page);
		if (last) onManualChange(manual.filter((b) => b.id !== last.id));
	};

	const boxNumber = (b: ManualBox) => onPage.findIndex((x) => x.id === b.id) + 1;

	return (
		<>
			<Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1, flexWrap: "wrap" }}>
				<ToggleButton
					value="draw"
					size="small"
					color="warning"
					selected={drawing}
					onChange={() => setDrawing((d) => !d)}
					sx={{ px: 1.5, gap: 0.75, textTransform: "none", fontWeight: 600 }}
				>
					<CropFreeIcon fontSize="small" />
					{drawing ? "Drawing: drag on the redacted page" : "Draw redaction box"}
				</ToggleButton>
				<Tooltip title="Undo the last box on this page">
					<span>
						<IconButton size="small" disabled={!onPage.length} onClick={undo}>
							<UndoIcon fontSize="small" />
						</IconButton>
					</span>
				</Tooltip>
				{onPage.length > 0 && (
					<Typography variant="caption" color="text.secondary">
						{onPage.length} manual box{onPage.length > 1 ? "es" : ""} on this page
					</Typography>
				)}
			</Box>

			<ImageCompare
				key={`${itemId}-${page}`}
				height={620}
				wheelZoom
				before={{ label: "Original", src: result.pages[page - 1]?.original ?? null }}
				after={{ label: "Redacted", src: onPage.length ? composite ?? masked : masked }}
				afterOverlay={{
					boxes: onPage.map((b, i) => ({ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h, label: String(i + 1) })),
					drawing,
					onDraw: addBox,
				}}
			/>

			{onPage.length > 0 && (
				<Box sx={{ mt: 1.5, border: 1, borderColor: "divider", borderRadius: 1.5, p: 1.5 }}>
					<Typography variant="subtitle2" sx={{ mb: 1 }}>
						Manual redactions on this page
					</Typography>
					{onPage.map((b) => {
						const choice = b.covers ?? OTHER;
						const options = [
							...(b.covers !== undefined && !open.some((e) => e.index === b.covers)
								? [result.entities.map((e, index) => ({ ...e, index }))[b.covers]]
								: []),
							...open,
						];
						return (
							<Box key={b.id} sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1, flexWrap: "wrap" }}>
								<Chip size="small" label={boxNumber(b)} sx={{ bgcolor: "#f2a93b", color: "#111", fontWeight: 700 }} />
								{!manualOnly && (
								<TextField
									select
									size="small"
									label="Covers"
									value={choice}
									onChange={(e) => {
										const v = Number(e.target.value);
										setBox(b.id, v === OTHER ? { covers: undefined } : { covers: v, label: result.entities[v].label });
										if (v === OTHER && !b.text.trim()) readBox({ ...b, covers: undefined });
									}}
									sx={{ minWidth: 240 }}
								>
									{options.map((e) => (
										<MenuItem key={e.index} value={e.index} disabled={coveredBy.has(e.index) && coveredBy.get(e.index)!.id !== b.id}>
											{e.label}: {e.text} (not placed by the service)
										</MenuItem>
									))}
									<MenuItem value={OTHER}>Something not detected…</MenuItem>
								</TextField>
								)}
								{choice === OTHER && (
									<>
										<TextField
											select
											size="small"
											label="Type"
											value={b.label}
											onChange={(e) => setBox(b.id, { label: e.target.value })}
											sx={{ minWidth: 130 }}
										>
											{MANUAL_LABELS.map((l) => (
												<MenuItem key={l} value={l}>
													{l}
												</MenuItem>
											))}
										</TextField>
										<TextField
											size="small"
											label={manualOnly ? "What it hides" : "Text in the box"}
											placeholder={
												manualOnly ? "Optional, e.g. the name" : reading[b.id] ? "Reading…" : "Read automatically; edit if wrong"
											}
											value={b.text}
											onChange={(e) => setBox(b.id, { text: e.target.value })}
											error={Boolean(readError[b.id])}
											helperText={reading[b.id] ? "Reading the text under the box…" : readError[b.id] || undefined}
											InputProps={{
												endAdornment: manualOnly ? undefined : (
													<InputAdornment position="end">
														{reading[b.id] ? (
															<CircularProgress size={16} />
														) : (
															<Tooltip title="Read the text under the box again">
																<IconButton size="small" edge="end" onClick={() => readBox(b, true)}>
																	<AutoFixHighIcon fontSize="small" />
																</IconButton>
															</Tooltip>
														)}
													</InputAdornment>
												),
											}}
											sx={{ flex: 1, minWidth: 220 }}
										/>
									</>
								)}
								<Tooltip title="Remove this box">
									<IconButton size="small" onClick={() => onManualChange(manual.filter((x) => x.id !== b.id))}>
										<DeleteOutlineIcon fontSize="small" />
									</IconButton>
								</Tooltip>
							</Box>
						);
					})}
					<Typography variant="caption" color="text.secondary">
						{manualOnly
							? "Boxes are burnt into the redacted PDF. Type and text are optional notes for the PII list and the saved session; they never go into the PDF."
							: "Boxes are burnt into the redacted PDF. Text in a box (read automatically or typed) is also replaced in the redacted text download."}
					</Typography>
				</Box>
			)}

			{open.length > 0 && !drawing && (
				<Alert
					severity="warning"
					sx={{ mt: 1.5 }}
					action={
						<Button color="inherit" size="small" onClick={() => setDrawing(true)}>
							Draw box
						</Button>
					}
				>
					Still visible on this page: {open.map((e) => `${e.label} "${e.text}"`).join(", ")}
				</Alert>
			)}

			<Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mt: 1.5, gap: 1, flexWrap: "wrap" }}>
				<Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
					{manualOnly ? (
						<Typography variant="caption" color="text.secondary">
							Manual mode: nothing was read or detected. Drag a box over everything to hide on each page.
						</Typography>
					) : pageEntities.length ? (
						pageEntities.map((e) => {
							const visible = open.some((o) => o.index === e.index);
							const boxed = coveredBy.has(e.index);
							return (
								<Chip
									key={e.index}
									size="small"
									variant={visible ? "outlined" : "filled"}
									color={visible ? "warning" : labelColor(e.label)}
									label={`${e.label}: ${e.text}${boxed ? " · manual" : ""}`}
									sx={{ maxWidth: 280 }}
								/>
							);
						})
					) : (
						<Typography variant="caption" color="text.secondary">
							Nothing detected on this page.
						</Typography>
					)}
				</Box>
				{result.pages.length > 1 && (
					<Pagination count={result.pages.length} page={page} onChange={(_, p) => setPage(p)} size="small" color="primary" />
				)}
			</Box>
		</>
	);
};

export default PagePanel;

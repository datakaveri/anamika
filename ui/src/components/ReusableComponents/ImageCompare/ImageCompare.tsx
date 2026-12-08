import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Box, IconButton, Tooltip, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import ZoomInIcon from "@mui/icons-material/ZoomIn";
import ZoomOutIcon from "@mui/icons-material/ZoomOut";
import RestartAltIcon from "@mui/icons-material/RestartAlt";

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const STEP = 0.5;

export interface ImageComparePaneProps {
	label: string;
	src: string | null;
	caption?: string;
	/** Shown in place of the image when src is null. */
	placeholder?: ReactNode;
}

interface ImageCompareProps {
	before: ImageComparePaneProps;
	after: ImageComparePaneProps;
	/** Fixed viewport height, in px. Both panes use it so they always match. */
	height?: number;
	/**
	 * Plain mouse wheel / trackpad zooms (toward the cursor) instead of scrolling
	 * the page, and double-click resets. Off by default: on a long output page a
	 * wheel over the image should keep scrolling the page, so there zoom needs
	 * Ctrl/Cmd + wheel. The OCR page, where the image is the page, turns it on.
	 */
	wheelZoom?: boolean;
	/**
	 * Boxes drawn over the "after" image (in its own pixels), and optionally
	 * drawing new ones by dragging on it. Used by the OCR page for manual
	 * redaction; the boxes themselves are burnt into `after.src` by the caller,
	 * these are numbered outlines so each can be told apart.
	 */
	afterOverlay?: {
		boxes: { id: string; x: number; y: number; w: number; h: number; label?: string }[];
		drawing?: boolean;
		onDraw?: (rect: { x: number; y: number; w: number; h: number }) => void;
	};
}

/**
 * Before/after image comparison with a shared zoom and pan.
 *
 * Two things matter for judging a redaction, and both are easy to get wrong:
 *
 *  - The panes must be the SAME SIZE. Source images differ in dimensions (a
 *    720x720 original beside a normalised 1920x1080 output, say), so each pane
 *    is a fixed-height viewport and the image is scaled to fit inside it rather
 *    than sizing the pane to the image.
 *  - Zoom and pan are SHARED, not per-pane. Comparing a plate or a burned-in
 *    label means looking at the same region in both; independent controls would
 *    make the user line them up by hand every time.
 */
const ImageCompare = ({ before, after, height = 380, wheelZoom = false, afterOverlay }: ImageCompareProps) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";

	const [zoom, setZoom] = useState(MIN_ZOOM);
	const [offset, setOffset] = useState({ x: 0, y: 0 });
	const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
	const gridRef = useRef<HTMLDivElement>(null);
	// Manual-box drawing on the "after" image: its wrapper (scaled with the image,
	// so its rect maps the cursor to image pixels), natural size, and the box
	// being dragged.
	const afterWrapRef = useRef<HTMLDivElement>(null);
	const [afterNatural, setAfterNatural] = useState<{ w: number; h: number } | null>(null);
	const [sketch, setSketch] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
	const drawing = Boolean(afterOverlay?.drawing && afterOverlay.onDraw);
	// The native wheel listener below reads these, so it sees current values
	// without being re-attached on every zoom step.
	const viewRef = useRef({ zoom, offset });
	viewRef.current = { zoom, offset };

	const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

	const reset = useCallback(() => {
		setZoom(MIN_ZOOM);
		setOffset({ x: 0, y: 0 });
	}, []);

	// Panning is meaningless at 1x and leaves the image stranded off-centre if a
	// previous drag is kept, so recentre whenever we return to fit.
	const applyZoom = (next: number) => {
		const z = clampZoom(next);
		setZoom(z);
		if (z === MIN_ZOOM) setOffset({ x: 0, y: 0 });
	};

	useEffect(() => {
		const up = () => (dragRef.current = null);
		window.addEventListener("pointerup", up);
		return () => window.removeEventListener("pointerup", up);
	}, []);

	const toImagePx = (e: React.PointerEvent) => {
		const el = afterWrapRef.current;
		if (!el || !afterNatural) return null;
		const r = el.getBoundingClientRect();
		const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
		const fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
		return { x: fx * afterNatural.w, y: fy * afterNatural.h };
	};

	const onDrawDown = (e: React.PointerEvent) => {
		const p = toImagePx(e);
		if (!p) return;
		(e.currentTarget as Element).setPointerCapture?.(e.pointerId);
		setSketch({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
	};
	const onDrawMove = (e: React.PointerEvent) => {
		if (!sketch) return;
		const p = toImagePx(e);
		if (p) setSketch({ ...sketch, x1: p.x, y1: p.y });
	};
	const onDrawUp = () => {
		if (!sketch) return;
		const r = {
			x: Math.round(Math.min(sketch.x0, sketch.x1)),
			y: Math.round(Math.min(sketch.y0, sketch.y1)),
			w: Math.round(Math.abs(sketch.x1 - sketch.x0)),
			h: Math.round(Math.abs(sketch.y1 - sketch.y0)),
		};
		setSketch(null);
		if (r.w >= 4 && r.h >= 4) afterOverlay?.onDraw?.(r); // ignore stray clicks
	};

	const onPointerDown = (e: React.PointerEvent) => {
		if (zoom === MIN_ZOOM) return;
		dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
	};

	const onPointerMove = (e: React.PointerEvent) => {
		const d = dragRef.current;
		if (!d) return;
		setOffset({ x: d.ox + (e.clientX - d.x), y: d.oy + (e.clientY - d.y) });
	};

	// Wheel zoom. A native, non-passive listener: React registers onWheel as
	// passive, so preventDefault() there cannot stop the page (or, with Ctrl, the
	// browser) from zooming/scrolling as well. Trackpad pinch arrives as
	// Ctrl + wheel, so it zooms in both modes.
	useEffect(() => {
		const grid = gridRef.current;
		if (!grid) return;
		const onWheel = (e: WheelEvent) => {
			const pane = (e.target as Element).closest<HTMLElement>("[data-compare-pane]");
			if (!pane || !pane.querySelector("img")) return;
			if (!wheelZoom && !e.ctrlKey && !e.metaKey) return; // don't hijack ordinary page scrolling
			e.preventDefault();
			const { zoom: z, offset: o } = viewRef.current;
			// Proportional step: one mouse notch (deltaY ~100) is about x1.16, and
			// a trackpad's many small deltas zoom smoothly instead of jumping.
			let next = clampZoom(z * Math.exp(-e.deltaY * 0.0015));
			if (next < MIN_ZOOM + 0.02) next = MIN_ZOOM;
			if (next === z) return;
			if (next === MIN_ZOOM) {
				setZoom(MIN_ZOOM);
				setOffset({ x: 0, y: 0 });
				return;
			}
			// Keep the point under the cursor fixed. The image is centred in the
			// pane and scaled about its centre, so with p the cursor relative to
			// the pane centre: screen = offset + zoom * local.
			const r = pane.getBoundingClientRect();
			const px = e.clientX - (r.left + r.width / 2);
			const py = e.clientY - (r.top + r.height / 2);
			setZoom(next);
			setOffset({ x: px - (next / z) * (px - o.x), y: py - (next / z) * (py - o.y) });
		};
		grid.addEventListener("wheel", onWheel, { passive: false });
		return () => grid.removeEventListener("wheel", onWheel);
	}, [wheelZoom]);

	const pct = (v: number, of: number) => `${(100 * v) / of}%`;

	const renderPane = (pane: ImageComparePaneProps, isAfter = false) => (
		<Box sx={{ minWidth: 0 }}>
			<Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
				{pane.label}
			</Typography>
			<Box
				onPointerDown={isAfter && drawing ? onDrawDown : onPointerDown}
				onPointerMove={isAfter && drawing ? onDrawMove : onPointerMove}
				onPointerUp={isAfter && drawing ? onDrawUp : undefined}
				onDoubleClick={wheelZoom && !(isAfter && drawing) ? reset : undefined}
				data-compare-pane=""
				sx={{
					height,
					borderRadius: "12px",
					border: "1px solid",
					borderColor: "divider",
					background: isDark ? "rgba(8,12,20,0.6)" : "#f8fafc",
					overflow: "hidden",
					display: "flex",
					alignItems: "center",
					justifyContent: "center",
					cursor: isAfter && drawing ? "crosshair" : pane.src && zoom > MIN_ZOOM ? "grab" : "default",
					touchAction: "none",
					"&:active": { cursor: isAfter && drawing ? "crosshair" : pane.src && zoom > MIN_ZOOM ? "grabbing" : "default" },
				}}
			>
				{pane.src ? (
					// The wrapper carries the zoom/pan transform so overlays drawn
					// inside it (manual boxes, in % of the image) scale with the image.
					<Box
						ref={isAfter ? afterWrapRef : undefined}
						sx={{
							position: "relative",
							display: "inline-block",
							maxWidth: "100%",
							lineHeight: 0,
							transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
							transformOrigin: "center center",
							transition: dragRef.current ? "none" : "transform 0.12s ease-out",
						}}
					>
						<Box
							component="img"
							src={pane.src}
							alt={pane.label}
							draggable={false}
							onLoad={
								isAfter
									? (e: React.SyntheticEvent<HTMLImageElement>) =>
											setAfterNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
									: undefined
							}
							sx={{
								display: "block",
								maxWidth: "100%",
								// contain, so differing source dimensions never change the
								// pane size — only how much of it the image fills.
								maxHeight: `${height - 2}px`,
								objectFit: "contain",
								userSelect: "none",
							}}
						/>
						{isAfter && afterOverlay && afterNatural && (
							<>
								{afterOverlay.boxes.map((b, i) => (
									<Box
										key={b.id}
										sx={{
											position: "absolute",
											left: pct(b.x, afterNatural.w),
											top: pct(b.y, afterNatural.h),
											width: pct(b.w, afterNatural.w),
											height: pct(b.h, afterNatural.h),
											outline: "2px solid #f2a93b",
											outlineOffset: "2px",
											pointerEvents: "none",
										}}
									>
										<Box
											component="span"
											sx={{
												position: "absolute",
												top: -20,
												left: -4,
												px: 0.5,
												lineHeight: "16px",
												fontSize: 11,
												fontWeight: 700,
												borderRadius: 0.5,
												bgcolor: "#f2a93b",
												color: "#111",
												whiteSpace: "nowrap",
											}}
										>
											{b.label ?? i + 1}
										</Box>
									</Box>
								))}
								{sketch && (
									<Box
										sx={{
											position: "absolute",
											left: pct(Math.min(sketch.x0, sketch.x1), afterNatural.w),
											top: pct(Math.min(sketch.y0, sketch.y1), afterNatural.h),
											width: pct(Math.abs(sketch.x1 - sketch.x0), afterNatural.w),
											height: pct(Math.abs(sketch.y1 - sketch.y0), afterNatural.h),
											bgcolor: "rgba(0,0,0,0.55)",
											outline: "2px dashed #f2a93b",
											pointerEvents: "none",
										}}
									/>
								)}
							</>
						)}
					</Box>
				) : (
					<Box sx={{ p: 3, textAlign: "center" }}>
						{pane.placeholder ?? (
							<Typography variant="body2" color="text.secondary">
								Nothing to show yet.
							</Typography>
						)}
					</Box>
				)}
			</Box>
			{pane.caption && (
				<Typography
					variant="caption"
					color="text.secondary"
					sx={{ display: "block", mt: 0.75 }}
				>
					{pane.caption}
				</Typography>
			)}
		</Box>
	);

	return (
		<Box>
			<Box
				sx={{
					display: "flex",
					alignItems: "center",
					justifyContent: "flex-end",
					gap: 0.5,
					mb: 1,
				}}
			>
				<Typography variant="caption" color="text.secondary" sx={{ mr: 1 }}>
					{drawing ? "drag on the redacted page to draw a box · " : zoom > MIN_ZOOM ? "drag to pan · " : wheelZoom ? "scroll to zoom · " : ""}
					{Math.round(zoom * 100)}%
				</Typography>
				<Tooltip title="Zoom out">
					<span>
						<IconButton size="small" onClick={() => applyZoom(zoom - STEP)} disabled={zoom <= MIN_ZOOM}>
							<ZoomOutIcon fontSize="small" />
						</IconButton>
					</span>
				</Tooltip>
				<Tooltip title="Zoom in">
					<span>
						<IconButton size="small" onClick={() => applyZoom(zoom + STEP)} disabled={zoom >= MAX_ZOOM}>
							<ZoomInIcon fontSize="small" />
						</IconButton>
					</span>
				</Tooltip>
				<Tooltip title="Reset zoom">
					<span>
						<IconButton size="small" onClick={reset} disabled={zoom === MIN_ZOOM && offset.x === 0 && offset.y === 0}>
							<RestartAltIcon fontSize="small" />
						</IconButton>
					</span>
				</Tooltip>
			</Box>

			<Box
				ref={gridRef}
				sx={{
					display: "grid",
					gap: 2,
					gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
				}}
			>
				{renderPane(before)}
				{renderPane(after, true)}
			</Box>
		</Box>
	);
};

export default ImageCompare;

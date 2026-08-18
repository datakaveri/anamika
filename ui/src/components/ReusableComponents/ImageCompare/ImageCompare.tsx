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
const ImageCompare = ({ before, after, height = 380 }: ImageCompareProps) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";

	const [zoom, setZoom] = useState(MIN_ZOOM);
	const [offset, setOffset] = useState({ x: 0, y: 0 });
	const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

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

	const onPointerDown = (e: React.PointerEvent) => {
		if (zoom === MIN_ZOOM) return;
		dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
	};

	const onPointerMove = (e: React.PointerEvent) => {
		const d = dragRef.current;
		if (!d) return;
		setOffset({ x: d.ox + (e.clientX - d.x), y: d.oy + (e.clientY - d.y) });
	};

	const onWheel = (e: React.WheelEvent) => {
		if (!e.ctrlKey && !e.metaKey) return; // don't hijack ordinary page scrolling
		e.preventDefault();
		applyZoom(zoom + (e.deltaY < 0 ? STEP : -STEP));
	};

	const renderPane = (pane: ImageComparePaneProps) => (
		<Box sx={{ minWidth: 0 }}>
			<Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
				{pane.label}
			</Typography>
			<Box
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onWheel={onWheel}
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
					cursor: pane.src && zoom > MIN_ZOOM ? "grab" : "default",
					touchAction: "none",
					"&:active": { cursor: pane.src && zoom > MIN_ZOOM ? "grabbing" : "default" },
				}}
			>
				{pane.src ? (
					<Box
						component="img"
						src={pane.src}
						alt={pane.label}
						draggable={false}
						sx={{
							maxWidth: "100%",
							maxHeight: "100%",
							// contain, so differing source dimensions never change the
							// pane size — only how much of it the image fills.
							objectFit: "contain",
							transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
							transformOrigin: "center center",
							transition: dragRef.current ? "none" : "transform 0.12s ease-out",
							userSelect: "none",
						}}
					/>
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
					{zoom > MIN_ZOOM ? "drag to pan · " : ""}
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
				sx={{
					display: "grid",
					gap: 2,
					gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
				}}
			>
				{renderPane(before)}
				{renderPane(after)}
			</Box>
		</Box>
	);
};

export default ImageCompare;

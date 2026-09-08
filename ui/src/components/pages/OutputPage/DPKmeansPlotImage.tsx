import { useEffect, useState } from "react";
import {
	Alert,
	Box,
	CircularProgress,
	Dialog,
	DialogContent,
	DialogTitle,
	IconButton,
	Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import ZoomInIcon from "@mui/icons-material/ZoomIn";
import { useDecryptedOutput } from "@/components/ReusableComponents/OutputDecrypt/useDecryptedOutput";

/**
 * One of the two k-means diagnostic plots (`plot_convergence` or `plot_wcss`),
 * fetched and decrypted exactly like the DICOM and image outputs.
 *
 * The engine encrypts these PNGs to this run's output key and uploads them to
 * blob storage next to the main result — the same thing it does for a
 * de-identified DICOM or a redacted image — so the field on the result is a
 * bare (unsigned) blob URL, not image bytes. `useDecryptedOutput` is the
 * existing machinery for that: it proxies the ciphertext through the
 * middleware's authenticated download route and decrypts it in a worker with
 * the per-run key already sitting in IndexedDB. Nothing new was needed here
 * beyond pointing that hook at a second (and third) field on the same result.
 *
 * A relative path (`"output/item_level_kmeans_wcss.png"`) is not that — it is
 * what the engine's own documentation shows for a file that never left its
 * local disk, and reaching it would need a different mechanism entirely. Shown
 * as a plain notice rather than attempted as a URL.
 */

const isAbsoluteUrl = (value: string) => /^https?:\/\//i.test(value.trim());

interface DPKmeansPlotImageProps {
	path?: string;
	title: string;
}

const DPKmeansPlotImage = ({ path, title }: DPKmeansPlotImageProps) => {
	const trimmed = typeof path === "string" ? path.trim() : "";
	const blobUrl = trimmed && isAbsoluteUrl(trimmed) ? trimmed : undefined;
	const decrypted = useDecryptedOutput(blobUrl);
	const [objectUrl, setObjectUrl] = useState<string | null>(null);
	const [zoomed, setZoomed] = useState(false);

	useEffect(() => {
		const blob = decrypted.output?.blob;
		if (!blob) return;
		const url = URL.createObjectURL(blob);
		setObjectUrl(url);
		return () => URL.revokeObjectURL(url);
	}, [decrypted.output]);

	if (!trimmed) {
		return (
			<Typography variant="body2" color="text.secondary">
				This run produced no {title.toLowerCase()}.
			</Typography>
		);
	}

	if (!blobUrl) {
		return (
			<Alert severity="info" sx={{ mt: 1 }}>
				<Typography variant="body2">
					The engine reported this plot as <code>{trimmed}</code> — a location on its
					own disk, not something the browser can fetch. It should be reported as an
					encrypted blob URL, the same way the other outputs are.
				</Typography>
			</Alert>
		);
	}

	if (decrypted.status === "error") {
		return (
			<Alert severity="warning" sx={{ mt: 1 }}>
				{decrypted.error ?? `Could not load ${title.toLowerCase()}.`}
			</Alert>
		);
	}

	if (!objectUrl) {
		return (
			<Box sx={{ display: "flex", alignItems: "center", gap: 1, py: 3 }}>
				<CircularProgress size={18} />
				<Typography variant="body2" color="text.secondary">
					Decrypting {title.toLowerCase()}…
				</Typography>
			</Box>
		);
	}

	// These plots are dense — axis labels and per-iteration markers are unreadable
	// at panel width, so the panel is a thumbnail and the real view is the dialog.
	// It reuses the same object URL, so opening it decrypts and fetches nothing.
	return (
		<>
			<Box
				sx={{
					position: "relative",
					cursor: "zoom-in",
					borderRadius: 1,
					overflow: "hidden",
					"&:hover .plot-zoom-hint": { opacity: 1 },
				}}
				onClick={() => setZoomed(true)}
			>
				<Box
					component="img"
					src={objectUrl}
					alt={title}
					title={`${title} — click to enlarge`}
					sx={{ width: "100%", height: "auto", display: "block" }}
				/>
				<Box
					className="plot-zoom-hint"
					sx={{
						position: "absolute",
						top: 6,
						right: 6,
						display: "flex",
						alignItems: "center",
						borderRadius: 1,
						p: 0.35,
						color: "#fff",
						backgroundColor: "rgba(0,0,0,0.55)",
						opacity: 0,
						transition: "opacity 0.15s ease",
						pointerEvents: "none",
					}}
				>
					<ZoomInIcon fontSize="small" />
				</Box>
			</Box>

			<Dialog
				open={zoomed}
				onClose={() => setZoomed(false)}
				maxWidth="xl"
				fullWidth
				scroll="paper"
			>
				<DialogTitle sx={{ pr: 6 }}>
					{title}
					<IconButton
						onClick={() => setZoomed(false)}
						sx={{ position: "absolute", right: 8, top: 8 }}
						aria-label="Close"
					>
						<CloseIcon />
					</IconButton>
				</DialogTitle>
				<DialogContent dividers sx={{ display: "flex", justifyContent: "center" }}>
					<Box
						component="img"
						src={objectUrl}
						alt={title}
						sx={{ maxWidth: "100%", height: "auto", display: "block" }}
					/>
				</DialogContent>
			</Dialog>
		</>
	);
};

export default DPKmeansPlotImage;

import type dicomParser from "dicom-parser";
import { useTheme } from "@mui/material/styles";
import { Box, Typography } from "@mui/material";
import AllDicomTags from "./AllDicomTags";

const PIXEL_KEYS = new Set(["PixelDataSample", "PixelDataBytes"]);

export interface DicomViewerProps {
	/** PNG data URL of the rendered image, or null when not renderable. */
	imageUrl: string | null;
	/** Tag keyword → value (as produced by dicomToRow). */
	tags: Record<string, unknown>;
	/** Optional caption under the image. */
	imageCaption?: string;
	/** Tag keywords to highlight (e.g. PHI tags that were removed). */
	highlightTags?: string[];
	/**
	 * Colour for highlighted rows, matching the summary chips above the tables:
	 * red for tags the enclave removed, green for tags it transformed.
	 *
	 * Deliberately a tint rather than strike-through — a struck-out value reads as
	 * "this data is gone", which is wrong for a hashed or tokenised tag whose
	 * value is still present, and is unnecessary for removed tags since the
	 * output pane simply doesn't list them.
	 */
	highlightTone?: "removed" | "transformed";
	/**
	 * Hide the image block entirely. Used when the images are shown elsewhere
	 * (e.g. a side-by-side comparison) and only the tag table is wanted here —
	 * without this, imageUrl={null} renders an "unavailable" placeholder that is
	 * misleading rather than absent.
	 */
	showImage?: boolean;
	/**
	 * The parsed file. When given, the configurable-tag table is followed by the
	 * pixel encoding and a read-only list of every tag the file carries.
	 */
	dataSet?: dicomParser.DataSet | null;
}

/**
 * Presentational DICOM viewer: renders the pixel image plus a two-column
 * tag table. Shared by the input upload preview and the anonymised output.
 */
const DicomViewer = ({
	imageUrl,
	tags,
	imageCaption,
	highlightTags = [],
	highlightTone = "removed",
	showImage = true,
	dataSet,
}: DicomViewerProps) => {
	const theme = useTheme();
	const isDark = theme.palette.mode === "dark";
	const highlight = new Set(highlightTags);

	// Same red/green as the summary chips above the tables, so the colour alone
	// tells you which pane you are reading and what happened to the tag.
	const highlightTint =
		highlightTone === "transformed"
			? { dark: "rgba(45,212,167,0.14)", light: "#f0fdf4", accent: "#16a34a" }
			: { dark: "rgba(220,38,38,0.14)", light: "#fef2f2", accent: "#dc2626" };

	const tagEntries = Object.entries(tags).filter(
		([key]) => !PIXEL_KEYS.has(key)
	);

	return (
		<Box
			sx={{
				display: "flex",
				gap: 2,
				flexWrap: "wrap",
				alignItems: "flex-start",
			}}
		>
			{/* Image */}
			{showImage && (
				<Box
					sx={{
						flex: "1 1 320px",
						minWidth: 240,
						display: "flex",
						flexDirection: "column",
						alignItems: "center",
						gap: 0.75,
						p: 1.5,
						border: "1px solid",
						borderColor: "divider",
						borderRadius: "12px",
						bgcolor: isDark ? "rgba(0,0,0,0.35)" : "#111",
					}}
				>
					{imageUrl ? (
						<img
							src={imageUrl}
							alt="DICOM preview"
							style={{
								maxWidth: "100%",
								maxHeight: 360,
								objectFit: "contain",
								borderRadius: 4,
							}}
						/>
					) : (
						<Box
							sx={{
								height: 200,
								display: "flex",
								alignItems: "center",
								justifyContent: "center",
								color: "#aaa",
								fontSize: "0.8125rem",
								textAlign: "center",
								px: 2,
							}}
						>
							Image preview unavailable (compressed or unsupported encoding)
						</Box>
					)}
					{imageCaption && (
						<Typography
							variant="caption"
							sx={{ color: isDark ? "text.secondary" : "#aaa" }}
						>
							{imageCaption}
						</Typography>
					)}
					</Box>
				)}

				{/* Tags */}
				<Box sx={{ flex: "1 1 320px", minWidth: 240 }}>
					<Box
						sx={{
							border: "1px solid",
							borderColor: "divider",
							borderRadius: "12px",
							overflow: "hidden",
						}}
					>
						{tagEntries.length === 0 ? (
							<Typography
								variant="body2"
								color="text.secondary"
								sx={{ p: 2 }}
							>
								No readable tags.
							</Typography>
						) : (
							tagEntries.map(([key, value], i) => {
								const isHighlighted = highlight.has(key);
								return (
									<Box
										key={key}
										sx={{
											display: "flex",
											gap: 1.5,
											px: 1.5,
											py: 0.75,
											bgcolor:
												i % 2 === 0 ? "transparent" : "action.hover",
											...(isHighlighted && {
												bgcolor: isDark
													? highlightTint.dark
													: highlightTint.light,
												borderLeft: `3px solid ${highlightTint.accent}`,
											}),
										}}
									>
										<Typography
											variant="caption"
											sx={{
												flex: "0 0 45%",
												fontWeight: 600,
												color: "text.secondary",
												wordBreak: "break-word",
											}}
										>
											{key}
										</Typography>
										<Typography
											variant="caption"
											sx={{
												flex: 1,
												fontFamily: "monospace",
												wordBreak: "break-word",
											}}
										>
											{String(value)}
										</Typography>
									</Box>
							);
						})
					)}
				</Box>
				{dataSet && <AllDicomTags dataSet={dataSet} />}
			</Box>
		</Box>
	);
};

export default DicomViewer;

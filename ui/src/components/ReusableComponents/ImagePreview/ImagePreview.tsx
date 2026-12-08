import { useEffect, useState } from "react";
import { Box, Typography } from "@mui/material";
import { localFileRef } from "@/store/localDataset/localFileRef";

interface ImagePreviewProps {
	/** Render this instead of the locally-held file (e.g. a decrypted output). */
	blob?: Blob | null;
	caption?: string;
	maxHeight?: number;
}

/**
 * Renders an image from a Blob held in the browser.
 *
 * Deliberately object-URL based rather than base64: a data: URI for a 700 KB PNG
 * is a ~1 MB string on the JS heap, whereas an object URL is a handle to
 * browser-managed storage. The URL is revoked on unmount so the blob can be
 * released.
 */
const ImagePreview = ({ blob, caption, maxHeight = 420 }: ImagePreviewProps) => {
	const [url, setUrl] = useState<string | null>(null);

	useEffect(() => {
		const source = blob ?? localFileRef.file;
		if (!source) {
			setUrl(null);
			return;
		}
		const objectUrl = URL.createObjectURL(source);
		setUrl(objectUrl);
		return () => URL.revokeObjectURL(objectUrl);
	}, [blob]);

	if (!url) {
		return (
			<Typography variant="body2" color="text.secondary">
				No image to preview.
			</Typography>
		);
	}

	return (
		<Box>
			<Box
				sx={{
					border: "1px solid",
					borderColor: "divider",
					borderRadius: "12px",
					overflow: "hidden",
					display: "inline-flex",
					maxWidth: "100%",
				}}
			>
				<Box
					component="img"
					src={url}
					alt={caption ?? "preview"}
					sx={{ display: "block", maxWidth: "100%", maxHeight, objectFit: "contain" }}
				/>
			</Box>
			{caption && (
				<Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
					{caption}
				</Typography>
			)}
		</Box>
	);
};

export default ImagePreview;

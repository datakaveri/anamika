import { Alert, Box, Button, LinearProgress, Typography } from "@mui/material";
import { formatFileSize } from "@/utils/fileUtils";
import type { DirectUploadStatus } from "@/types/directUploadTypes";

interface Props {
	status: DirectUploadStatus;
	sentBytes: number;
	totalBytes: number;
	chunkIndex: number;
	totalChunks: number;
	error: string | null;
	elapsedMs: number;
	onCancel?: () => void;
	onRetry?: () => void;
}

function formatDuration(ms: number): string {
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return `${seconds}s`;
	return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

const DatasetUploadProgress = ({
	status,
	sentBytes,
	totalBytes,
	chunkIndex,
	totalChunks,
	error,
	elapsedMs,
	onCancel,
	onRetry,
}: Props) => {
	const active = status === "preparing" || status === "uploading" || status === "finalizing";
	const percent = totalBytes > 0 ? Math.min(100, (sentBytes / totalBytes) * 100) : 0;

	// Throughput and ETA are only meaningful once enough has moved to smooth out
	// the first chunk's ramp-up; showing them immediately produces wild numbers.
	const bytesPerSecond = elapsedMs > 1500 && sentBytes > 0 ? sentBytes / (elapsedMs / 1000) : null;
	const remainingMs =
		bytesPerSecond && bytesPerSecond > 0 && totalBytes > sentBytes
			? ((totalBytes - sentBytes) / bytesPerSecond) * 1000
			: null;

	if (status === "idle") return null;

	return (
		<Box sx={{ mt: 2 }}>
			{active && (
				<>
					<Box
						sx={{
							display: "flex",
							justifyContent: "space-between",
							alignItems: "baseline",
							mb: 0.5,
							gap: 2,
							flexWrap: "wrap",
						}}
					>
						<Typography variant="body2" fontWeight={600}>
							{status === "preparing"
								? "Preparing secure upload…"
								: status === "finalizing"
								? "Verifying upload in the secure environment…"
								: `Uploading chunk ${chunkIndex + 1} of ${totalChunks}`}
						</Typography>
						<Typography variant="caption" color="text.secondary">
							{formatFileSize(sentBytes)} / {formatFileSize(totalBytes)}
							{bytesPerSecond && ` · ${formatFileSize(bytesPerSecond)}/s`}
							{remainingMs !== null && ` · ~${formatDuration(remainingMs)} left`}
						</Typography>
					</Box>
					<LinearProgress
						variant={status === "preparing" ? "indeterminate" : "determinate"}
						value={percent}
						sx={{ height: 8, borderRadius: 4 }}
					/>
					{onCancel && (
						<Box sx={{ display: "flex", justifyContent: "flex-end", mt: 1 }}>
							<Button size="small" color="inherit" onClick={onCancel}>
								Cancel
							</Button>
						</Box>
					)}
				</>
			)}

			{status === "succeeded" && (
				<Alert severity="success">
					Dataset encrypted and uploaded to the secure environment ({formatFileSize(totalBytes)} in{" "}
					{totalChunks} {totalChunks === 1 ? "chunk" : "chunks"}, verified).
				</Alert>
			)}

			{status === "cancelled" && (
				<Alert
					severity="warning"
					action={
						onRetry && (
							<Button size="small" color="inherit" onClick={onRetry}>
								Start again
							</Button>
						)
					}
				>
					Upload cancelled.
				</Alert>
			)}

			{status === "failed" && (
				<Alert
					severity="error"
					action={
						onRetry && (
							<Button size="small" color="inherit" onClick={onRetry}>
								Retry
							</Button>
						)
					}
				>
					{error || "Upload failed."}
				</Alert>
			)}
		</Box>
	);
};

export default DatasetUploadProgress;

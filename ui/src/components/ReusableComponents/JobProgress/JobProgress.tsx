import { ReactNode } from "react";
import { Box, Typography, Chip, LinearProgress, Button } from "@mui/material";
import CancelIcon from "@mui/icons-material/Cancel";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";
import VpnKeyIcon from "@mui/icons-material/VpnKey";
import SendIcon from "@mui/icons-material/Send";
import MemoryIcon from "@mui/icons-material/Memory";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import type { JobEvent, JobState } from "@/types/jobTypes";
import { isTerminalJobState } from "@/types/jobTypes";

/**
 * The job's real state transitions, from GET /jobs/<id>/events.
 *
 * This replaces the old "step 1 of 11" counter, which counted UI wizard steps
 * and so kept counting while the job sat untouched in a queue. These timestamps
 * come from the scheduler, so a job that has been QUEUED for six minutes looks
 * different from one that is RUNNING — a distinction the counter could not make.
 */

const ORDER: JobState[] = [
	"UPLOADING",
	"QUEUED",
	"KEYED",
	"DISPATCHING",
	"RUNNING",
	"COMPLETED",
];

const LABELS: Record<string, string> = {
	CREATED: "Created",
	UPLOADING: "Uploading",
	QUEUED: "Queued",
	KEYED: "Key sealed to secure environment",
	DISPATCHING: "Sending to secure environment",
	RUNNING: "Running in secure environment",
	COMPLETED: "Completed",
	FAILED: "Failed",
	CANCELLED: "Cancelled",
};

// One glyph per state, so the timeline can be read at a glance rather than by
// comparing five similar sentences.
const STEP_ICONS: Record<string, ReactNode> = {
	UPLOADING: <CloudUploadIcon fontSize="small" />,
	QUEUED: <HourglassEmptyIcon fontSize="small" />,
	KEYED: <VpnKeyIcon fontSize="small" />,
	DISPATCHING: <SendIcon fontSize="small" />,
	RUNNING: <MemoryIcon fontSize="small" />,
	COMPLETED: <CheckCircleIcon fontSize="small" />,
};

function formatTime(at: string): string {
	const d = new Date(at);
	return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString();
}

/** One box of the timeline. The default is the middleware job queue's; the AO path passes its own. */
export interface ProgressStep { state: string; label: string; icon: ReactNode }
const DEFAULT_STEPS: ProgressStep[] = ORDER.map((s) => ({ state: s, label: LABELS[s], icon: STEP_ICONS[s] }));

/** Elapsed between the first event and the last, in human terms. Events without a time are skipped. */
function elapsed(all: { at: string }[]): string | null {
	const events = all.filter((e) => e.at && !Number.isNaN(new Date(e.at).getTime()));
	if (events.length < 2) return null;
	const first = new Date(events[0].at).getTime();
	const last = new Date(events[events.length - 1].at).getTime();
	const secs = Math.round((last - first) / 1000);
	if (secs < 60) return `${secs}s`;
	return `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

interface JobProgressProps {
	/**
	 * Presence check only — the id gates whether this panel renders at all, and
	 * is deliberately not displayed. It means nothing to the user and the state
	 * chips below carry everything they need to read the run.
	 */
	jobId: string | null;
	state: JobState | string | null;
	queuePosition: number | null;
	/** States reached, in order. An event with an empty `at` is reached at an unknown time ("—"). */
	events: (JobEvent | { state: string; at: string; detail?: string })[];
	error: string | null;
	onCancel?: () => void;
	cancelling?: boolean;
	/** The timeline's boxes; defaults to the middleware queue's states. */
	steps?: ProgressStep[];
	/** Labels for states that are not boxes (FAILED, …); merged over the defaults. */
	stateLabels?: Record<string, string>;
	/** Whether `state` is final; defaults to the middleware queue's terminal states. */
	terminal?: boolean;
}

const JobProgress = ({
	jobId,
	state,
	queuePosition,
	events,
	error,
	onCancel,
	cancelling,
	steps = DEFAULT_STEPS,
	stateLabels,
	terminal: terminalProp,
}: JobProgressProps) => {
	if (!jobId) return null;

	const labels: Record<string, string> = { ...LABELS, ...Object.fromEntries(steps.map((s) => [s.state, s.label])), ...stateLabels };
	const terminal = terminalProp ?? isTerminalJobState(state as JobState | null);
	const failed = state === "FAILED" || state === "CANCELLED";
	const reached = new Set(events.map((e) => e.state));
	const total = elapsed(events);

	return (
		<Box sx={{ mb: 3 }}>
			<Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1, flexWrap: "wrap" }}>
				<Chip
					size="small"
					label={labels[state ?? ""] || state || "…"}
					color={failed ? "error" : terminal ? "success" : "info"}
				/>
				{state === "QUEUED" && queuePosition != null && queuePosition > 0 && (
					<Chip
						size="small"
						variant="outlined"
						label={`${queuePosition} ahead`}
						title="Jobs in front of yours"
					/>
				)}
				{total && (
					<Typography variant="caption" color="text.secondary">
						{total} elapsed
					</Typography>
				)}
				<Box sx={{ flexGrow: 1 }} />
				{/* Cancel releases the enclave and destroys the spooled ciphertext, so
				    it is offered only while there is something left to stop. */}
				{!terminal && onCancel && (
					<Button
						size="small"
						color="error"
						variant="outlined"
						startIcon={<CancelIcon />}
						onClick={onCancel}
						disabled={cancelling}
					>
						{cancelling ? "Cancelling…" : "Cancel job"}
					</Button>
				)}
			</Box>

			{!terminal && <LinearProgress sx={{ mb: 1.5, borderRadius: 1 }} />}

			<Box
				sx={{
					display: "flex",
					gap: 1,
					flexWrap: "wrap",
					justifyContent: "center",
					// Wide timelines scroll inside themselves rather than stretching the page.
					overflowX: "auto",
				}}
			>
				{steps.map(({ state: step, label, icon }) => {
					const done = reached.has(step);
					// With an explicit `terminal` (the AO path), a final state is shown done, not in progress.
					// The middleware page passes none and keeps its look unchanged.
					const current = state === step && !(terminalProp && terminal);
					const at = events.find((e) => e.state === step)?.at;
					return (
						<Box
							key={step}
							sx={{
								px: 1.25,
								py: 0.75,
								borderRadius: 1,
								minWidth: 110,
								border: "1px solid",
								borderColor: current ? "info.main" : done ? "success.main" : "divider",
								opacity: done || current ? 1 : 0.45,
							}}
						>
							<Box
								sx={{
									display: "flex",
									alignItems: "center",
									justifyContent: "center",
									gap: 0.75,
									color: current ? "info.main" : done ? "success.main" : "text.disabled",
								}}
							>
								{icon}
								<Typography
									variant="caption"
									fontWeight={current ? 700 : 500}
									sx={{ color: "text.primary" }}
								>
									{label}
								</Typography>
							</Box>
							<Typography
								variant="caption"
								color="text.secondary"
								sx={{ display: "block", textAlign: "center" }}
							>
								{at ? formatTime(at) : "—"}
							</Typography>
						</Box>
					);
				})}
			</Box>

			{error && (
				<Typography variant="body2" color="error" sx={{ mt: 1 }}>
					{error}
				</Typography>
			)}
		</Box>
	);
};

export default JobProgress;

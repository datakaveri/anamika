import { useMemo, useState } from "react";
import { useSelector } from "react-redux";
import {
	Alert,
	Box,
	Button,
	Chip,
	CircularProgress,
	Collapse,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	IconButton,
	Link,
	TextField,
	Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import SendIcon from "@mui/icons-material/Send";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CheckIcon from "@mui/icons-material/Check";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import type { RootState } from "@/store/store";
import { issue_report } from "@/environments/environments";
import { collectReportContext, formatReport } from "./reportContext";
import { sendIssueReport } from "./reportApi";

const CATEGORIES = [
	"Run failed or hung",
	"Wrong or unexpected output",
	"Upload or download problem",
	"Something in the UI is broken",
	"Question or suggestion",
] as const;

interface Props {
	open: boolean;
	onClose: () => void;
	/** Pre-selects a category when opened from a specific failure. */
	defaultCategory?: (typeof CATEGORIES)[number];
}

const ReportIssueDialog = ({ open, onClose, defaultCategory }: Props) => {
	const [description, setDescription] = useState("");
	const [category, setCategory] = useState<string>(defaultCategory ?? CATEGORIES[0]);
	const [showDetails, setShowDetails] = useState(false);
	const [copied, setCopied] = useState(false);
	const [copyFailed, setCopyFailed] = useState(false);
	const [emailed, setEmailed] = useState(false);
	const [sending, setSending] = useState(false);
	const [sent, setSent] = useState(false);
	const [sendError, setSendError] = useState<string | null>(null);

	// Snapshot the store on open, not on every keystroke — a job that changes
	// state while the user is typing would otherwise silently rewrite the very
	// context they are reporting about.
	const state = useSelector((s: RootState) => s);
	const context = useMemo(
		() => collectReportContext(state),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[open]
	);

	const report = formatReport(description, category, context);
	const subject = `ANAMIKA issue — ${category}${context.jobId ? ` (job ${context.jobId})` : ""}`;
	const tooLongToMail = report.length > issue_report.maxMailtoBodyChars;

	const handleCopy = async () => {
		setCopyFailed(false);
		try {
			await navigator.clipboard.writeText(report);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 2500);
		} catch {
			// Clipboard access is refused outside a secure context and in some
			// locked-down browsers. Say so rather than showing a tick for a copy
			// that did not happen — the report is on screen and can be selected.
			setCopyFailed(true);
		}
	};

	const openMailClient = () => {
		const body = tooLongToMail
			? `${report.slice(0, issue_report.maxMailtoBodyChars)}\n\n[report truncated — use "Copy report" in ANAMIKA for the full text]`
			: report;
		const href = `mailto:${encodeURIComponent(issue_report.email)}?subject=${encodeURIComponent(
			subject
		)}&body=${encodeURIComponent(body)}`;

		// A synthetic anchor with target="_blank", not `window.location.href`.
		// Assigning to location navigates THIS tab at the mailto: URL and, where the
		// browser has no handler for it, can leave the user staring at a blank page
		// with the whole wizard — job id, keys, upload progress — gone. They came
		// here to report a problem, not to be handed a second one.
		//
		// Not window.open() either: for a protocol URL that reliably leaves a
		// stranded blank tab behind after the handler fires. An anchor click inside
		// a user gesture hands off to the OS mail client and is not popup-blocked.
		const link = document.createElement("a");
		link.href = href;
		link.target = "_blank";
		link.rel = "noopener noreferrer";
		document.body.appendChild(link);
		link.click();
		link.remove();

		// mailto: fails silently when nothing is registered to handle it — no error,
		// no tab, nothing. Say so rather than letting the user assume it sent.
		setEmailed(true);
	};

	/**
	 * Send it, without the user leaving the page.
	 *
	 * The mail client is the FALLBACK, and only for the one failure that warrants
	 * it: the endpoint not being there. A 500 means the service exists and is
	 * broken — quietly opening a mail client in that case would hide an outage
	 * from the person already trying to report a problem, so that surfaces as an
	 * error with the mail route offered as a manual choice.
	 */
	const handleSend = async () => {
		setSending(true);
		setSendError(null);
		setEmailed(false);
		try {
			const outcome = await sendIssueReport({
				to: issue_report.email,
				subject,
				category,
				description: description.trim(),
				report,
				context,
			});
			if (outcome.ok) {
				setSent(true);
			} else if (outcome.endpointMissing) {
				openMailClient();
			} else {
				setSendError(outcome.reason);
			}
		} finally {
			setSending(false);
		}
	};

	const handleClose = () => {
		setCopied(false);
		setCopyFailed(false);
		setEmailed(false);
		setSent(false);
		setSendError(null);
		onClose();
	};

	return (
		<Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
			<DialogTitle sx={{ pr: 6 }}>
				Report an issue
				<IconButton
					onClick={handleClose}
					sx={{ position: "absolute", right: 12, top: 12 }}
					size="small"
				>
					<CloseIcon fontSize="small" />
				</IconButton>
			</DialogTitle>

			<DialogContent dividers>
				<Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
					Sent straight to{" "}
					<Link href={`mailto:${issue_report.email}`}>{issue_report.email}</Link> — you stay on
					this page. Expand the details below to see exactly what goes with it.
				</Typography>

				<Typography variant="caption" fontWeight={600} sx={{ display: "block", mb: 0.75 }}>
					What kind of issue?
				</Typography>
				<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 2.5 }}>
					{CATEGORIES.map((option) => (
						<Chip
							key={option}
							label={option}
							size="small"
							onClick={() => setCategory(option)}
							color={category === option ? "primary" : "default"}
							variant={category === option ? "filled" : "outlined"}
						/>
					))}
				</Box>

				<TextField
					autoFocus
					fullWidth
					multiline
					minRows={4}
					label="What happened?"
					placeholder="What were you doing, what did you expect, and what happened instead?"
					value={description}
					onChange={(e) => {
						setDescription(e.target.value);
						// Editing means they are composing a new report — a lingering
						// "sent" or "mail client opened" would be about the old one.
						setEmailed(false);
						setSent(false);
						setSendError(null);
					}}
				/>

				<Button
					size="small"
					onClick={() => setShowDetails((v) => !v)}
					endIcon={showDetails ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					sx={{ mt: 1.5, textTransform: "none" }}
				>
					{showDetails ? "Hide" : "Show"} what will be attached
				</Button>

				<Collapse in={showDetails}>
					<Box
						component="pre"
						sx={{
							mt: 1,
							p: 1.5,
							borderRadius: 1,
							border: "1px solid",
							borderColor: "divider",
							bgcolor: "action.hover",
							fontSize: "0.72rem",
							lineHeight: 1.5,
							whiteSpace: "pre-wrap",
							wordBreak: "break-word",
							maxHeight: 260,
							overflow: "auto",
						}}
					>
						{report}
					</Box>
					<Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
						Your dataset, its column names and its contents are never included — only the
						run's status.
					</Typography>
				</Collapse>



				{sent && (
					<Alert severity="success" sx={{ mt: 2 }}>
						Report sent. Thank you — you can close this.
					</Alert>
				)}

				{sendError && (
					<Alert
						severity="error"
						sx={{ mt: 2 }}
						action={
							<Button color="inherit" size="small" onClick={openMailClient}>
								Send by email
							</Button>
						}
					>
						{sendError} Nothing was lost — retry, send it through your mail client, or copy
						the report and send it yourself.
					</Alert>
				)}

				{emailed && (
					<Alert severity="info" sx={{ mt: 2 }}>
						Direct sending is not available on this deployment, so your mail client was
						opened in a new tab with the report filled in — this page is untouched.
						{tooLongToMail
							? " The report was too long for a pre-filled message and has been trimmed: use Copy report for the full text."
							: ""}{" "}
						If nothing happened, no mail app is registered in this browser: use{" "}
						<strong>Copy report</strong> and send it to{" "}
						<Link href={`mailto:${issue_report.email}`}>{issue_report.email}</Link> yourself.
					</Alert>
				)}

				{copyFailed && (
					<Alert severity="warning" sx={{ mt: 2 }}>
						This browser would not give the page clipboard access. Open{" "}
						<strong>Show what will be attached</strong> above and copy the text by hand.
					</Alert>
				)}
			</DialogContent>

			<DialogActions sx={{ px: 3, py: 2 }}>
				<Button
					onClick={handleCopy}
					startIcon={copied ? <CheckIcon /> : <ContentCopyIcon />}
					color={copied ? "success" : "primary"}
				>
					{copied ? "Copied" : "Copy report"}
				</Button>
				<Box sx={{ flexGrow: 1 }} />
				<Button onClick={handleClose} color="inherit">
					Cancel
				</Button>
				<Button
					variant="contained"
					onClick={handleSend}
					startIcon={sending ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
					disabled={!description.trim() || sending || sent}
				>
					{sending ? "Sending…" : sent ? "Sent" : "Send report"}
				</Button>
			</DialogActions>
		</Dialog>
	);
};

export default ReportIssueDialog;

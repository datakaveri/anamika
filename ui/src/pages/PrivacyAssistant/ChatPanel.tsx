import { useRef, useState, useEffect, useMemo } from "react";
import {
	Box,
	Button,
	Chip,
	CircularProgress,
	IconButton,
	Paper,
	TextField,
	Tooltip,
	Typography,
	Alert,
} from "@mui/material";
import SendIcon from "@mui/icons-material/Send";
import ChatIcon from "@mui/icons-material/Chat";
import { useDispatch, useSelector } from "react-redux";
import {
	addChatMessage,
	applyUpdate,
	dismissUpdates,
	getAssistantPhase,
	getChatOpenRequest,
	getChatFollowups,
	getChatHistory,
	getChatError,
	getChatLoading,
	getPendingUpdates,
	getSessionId,
	runChat,
} from "@/store/privacyAssistant/privacyAssistantSlice";
import { ChatUpdate } from "@/types/privacyAssistantTypes";

const generateUUID = () =>
	"xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
		const r = (Math.random() * 16) | 0;
		return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
	});

interface ChatPanelProps {
	open?: boolean;
	zIndex?: number;
}

const ANALYSING_PHASES = new Set(["scanning", "suggesting", "phase1_review"]);

const ChatPanel = ({ open = true, zIndex = 1400 }: ChatPanelProps) => {
	const dispatch = useDispatch();
	const assistantPhase = useSelector(getAssistantPhase);
	const chatOpenRequest = useSelector(getChatOpenRequest);
	const sessionId = useSelector(getSessionId);
	const chatHistory = useSelector(getChatHistory);
	const chatFollowups = useSelector(getChatFollowups);
	const chatLoading = useSelector(getChatLoading);
	const pendingUpdates = useSelector(getPendingUpdates);
	const chatError = useSelector(getChatError);
	const [inputValue, setInputValue] = useState("");
	const [minimized, setMinimized] = useState(true);
	const bottomRef = useRef<HTMLDivElement>(null);

	const hasScanSession = assistantPhase === "phase2_review";
	const isAnalysing = ANALYSING_PHASES.has(assistantPhase);

	// Stable fallback session ID for general chat (no scan context)
	const fallbackSessionId = useMemo(() => generateUUID(), []);
	const effectiveSessionId = sessionId ?? fallbackSessionId;

	/*
	 * No auto-expand when the scan completes.
	 *
	 * The panel is a fixed drawer on the right, and the results it would open
	 * over are the assistant dialog — including the derived-column warnings and
	 * notes that sit in that dialog's right-hand column. Every route into the
	 * chat now asks for it explicitly ("Ask assistant", the per-column chips),
	 * so opening it unbidden only cost the user the results they just waited for.
	 */

	// "Ask assistant", from wherever it is pressed. The panel is mounted once
	// at the router, so the request arrives through the store rather than as a
	// prop from whichever view holds the button.
	useEffect(() => {
		if (chatOpenRequest > 0) setMinimized(false);
	}, [chatOpenRequest]);

	useEffect(() => {
		bottomRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [chatHistory, chatLoading]);

	/**
	 * Count the wait out loud.
	 *
	 * Answers take 30-50s: the model is qwen3:8b on CPU on the agent host, and
	 * measured round trips through the middleware were 28s, 45s and 49s. A bare
	 * "Thinking…" for three quarters of a minute reads as hung, and the natural
	 * response is to reload — losing the session. Showing the seconds, and saying
	 * up front that a minute is normal, costs nothing and removes the doubt.
	 */
	const [waitedSeconds, setWaitedSeconds] = useState(0);
	useEffect(() => {
		if (!chatLoading) {
			setWaitedSeconds(0);
			return;
		}
		const started = Date.now();
		const id = window.setInterval(
			() => setWaitedSeconds(Math.round((Date.now() - started) / 1000)),
			1000
		);
		return () => window.clearInterval(id);
	}, [chatLoading]);

	// Expand automatically when a new message arrives
	useEffect(() => {
		if (chatHistory.length > 0) setMinimized(false);
	}, [chatHistory.length]);

	const [lastQuestion, setLastQuestion] = useState<string | null>(null);

	const sendMessage = (text: string) => {
		if (!text.trim() || chatLoading) return;
		dispatch(addChatMessage({ role: "user", content: text }));
		setLastQuestion(text);
		setInputValue("");
		dispatch(runChat({ sessionId: effectiveSessionId, message: text }) as any);
	};

	// The question is already in the transcript, so a retry re-sends rather than
	// appending a duplicate user bubble.
	const retryLastQuestion = () => {
		if (!lastQuestion || chatLoading) return;
		dispatch(runChat({ sessionId: effectiveSessionId, message: lastQuestion }) as any);
	};

	const handleKeyDown = (e: React.KeyboardEvent) => {
		if (e.key === "Enter" && !e.shiftKey) {
			e.preventDefault();
			sendMessage(inputValue);
		}
	};

	const handleApplyUpdate = (update: ChatUpdate) => {
		dispatch(applyUpdate(update));
	};

	if (!open) return null;

	const tabColor = hasScanSession ? "#1e1b4b" : isAnalysing ? "#4338ca" : "#374151";

	// Panel total width = 48px handle + 352px content = 400px
	// Minimized: slide the content width right so only the 48px handle peeks
	// out at the right edge.
	//
	// On a phone the 400px desktop width is wider than the viewport itself, so
	// the panel takes the full screen and the slide distance becomes viewport-
	// relative — a fixed 352px would leave the handle stranded off-screen on a
	// 360px device, making the panel impossible to reopen once minimised.
	return (
		<Box
			sx={{
				position: "fixed",
				right: 0,
				top: { xs: 56, md: 64 },
				bottom: 0,
				width: { xs: "100vw", md: 400 },
				zIndex,
				display: "flex",
				transform: minimized
					? { xs: "translateX(calc(100vw - 48px))", md: "translateX(352px)" }
					: "translateX(0)",
				transition: "transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
				pointerEvents: "none",
			}}
		>
			{/* Handle — left 48px × 120px pill, vertically centred */}
			<Box
				onClick={() => setMinimized((v) => !v)}
				sx={{
					width: 48,
					height: 120,
					flexShrink: 0,
					alignSelf: "center",
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					justifyContent: "center",
					gap: 1,
					bgcolor: tabColor,
					borderRadius: "8px 0 0 8px",
					cursor: "pointer",
					pointerEvents: "all",
					boxShadow: "-4px 0 12px rgba(0,0,0,0.25)",
					"&:hover": { filter: "brightness(1.2)" },
					transition: "background 0.2s",
					position: "relative",
				}}
			>
				<ChatIcon sx={{ color: "white", fontSize: 20 }} />
				<Typography
					sx={{
						color: "white",
						writingMode: "vertical-lr",
						transform: "rotate(180deg)",
						fontSize: "0.68rem",
						fontWeight: 700,
						letterSpacing: "0.5px",
						userSelect: "none",
					}}
				>
					{minimized ? "Chat" : "Close"}
				</Typography>
				{minimized && pendingUpdates && pendingUpdates.length > 0 && (
					<Box
						sx={{
							position: "absolute",
							top: 8,
							left: 8,
							width: 10,
							height: 10,
							bgcolor: "#ef4444",
							borderRadius: "50%",
						}}
					/>
				)}
			</Box>

			{/* Content panel — right 352px */}
			<Box
				sx={{
					flex: 1,
					display: "flex",
					flexDirection: "column",
					background: "rgba(10, 8, 35, 0.90)",
					backdropFilter: "blur(22px) saturate(1.6)",
					WebkitBackdropFilter: "blur(22px) saturate(1.6)",
					borderLeft: "1px solid rgba(255,255,255,0.07)",
					boxShadow: "-4px 0 40px rgba(0,0,0,0.45)",
					pointerEvents: "all",
					overflow: "hidden",
				}}
			>
				{/* Header */}
				<Box className="chat-panel-header">
					<Typography variant="subtitle1" fontWeight={700}>
						Privacy Assistant
					</Typography>
				</Box>

				{/* Analysing spinner */}
				{isAnalysing && (
					<Box sx={{ px: 3, py: 1.5, borderBottom: "1px solid rgba(255,255,255,0.07)", display: "flex", alignItems: "center", gap: 1 }}>
						<CircularProgress size={14} sx={{ color: "rgba(255,255,255,0.5)" }} />
						<Typography variant="caption" sx={{ color: "rgba(255,255,255,0.45)" }}>
							Analysis in progress — chat will have full context once done.
						</Typography>
					</Box>
				)}

				{/* Messages */}
				{!isAnalysing && (
					<>
						<Box className="chat-panel-messages">
							{chatHistory.length === 0 && (
								<Box className="chat-empty-state">
									<Typography variant="body2" sx={{ color: "rgba(255,255,255,0.5)", textAlign: "center" }}>
										{hasScanSession
											? "Ask me anything about your dataset's privacy risks, the suggested techniques, or why a column was flagged."
											: "Ask me anything about differential privacy, TEE anonymisation, or data protection. Run a Privacy Assistant scan for dataset-specific context."}
									</Typography>
								</Box>
							)}

							{chatHistory.map((msg, idx) => (
								<Box key={idx} className={`chat-bubble chat-bubble--${msg.role}`}>
									<Typography variant="body2">{msg.content}</Typography>
								</Box>
							))}

							{chatLoading && (
								<Box className="chat-bubble chat-bubble--assistant chat-bubble--loading">
									<CircularProgress size={14} />
									<Box sx={{ ml: 1 }}>
										<Typography variant="body2" color="text.secondary">
											Thinking… {waitedSeconds > 2 ? `${waitedSeconds}s` : ""}
										</Typography>
										{waitedSeconds > 6 && (
											<Typography variant="caption" color="text.secondary">
												The model takes time to respond. Don't reload.
											</Typography>
										)}
									</Box>
								</Box>
							)}

							{chatError && (
								<Alert
									severity="error"
									sx={{ mb: 1, fontSize: "0.78rem" }}
									action={
										lastQuestion ? (
											<Button size="small" color="inherit" onClick={retryLastQuestion}>
												Retry
											</Button>
										) : undefined
									}
								>
									<Typography variant="body2" fontWeight={600} sx={{ mb: 0.25 }}>
										Could not reach the assistant
									</Typography>
									<Typography variant="caption">
										{chatError}
										{!hasScanSession && (
											<>
												{" "}
												Chat currently needs a scan session even for general questions — open{" "}
												<strong>Privacy Assistant</strong> on the configuration step and run a
												scan first.
											</>
										)}
									</Typography>
								</Alert>
							)}

							{pendingUpdates && pendingUpdates.length > 0 && (
								<Box sx={{ mt: 1 }}>
									{pendingUpdates.map((update, idx) => (
										<Alert
											key={idx}
											severity="info"
											sx={{ mb: 1, fontSize: "0.78rem" }}
											action={
												<Box sx={{ display: "flex", gap: 0.5, flexDirection: "column" }}>
													<Button size="small" variant="contained" onClick={() => handleApplyUpdate(update)}>
														Apply
													</Button>
													<Button size="small" onClick={() => dispatch(dismissUpdates())}>
														Ignore
													</Button>
												</Box>
											}
										>
											Change <strong>{update.column}</strong> → <strong>{update.new_action}</strong>
											{update.reason ? `: ${update.reason}` : ""}
										</Alert>
									))}
								</Box>
							)}

							<div ref={bottomRef} />
						</Box>

						{/* Follow-up chips */}
						{chatFollowups.length > 0 && (
							<Box className="chat-followups">
								<Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: "block" }}>
									Suggested questions:
								</Typography>
								<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
									{chatFollowups.map((q, idx) => (
										<Chip
											key={idx}
											label={q}
											size="small"
											variant="outlined"
											onClick={() => sendMessage(q)}
											sx={{ cursor: "pointer", fontSize: "0.68rem" }}
										/>
									))}
								</Box>
							</Box>
						)}

						{/* Input */}
						<Paper elevation={2} className="chat-input-area">
							<TextField
								fullWidth
								multiline
								maxRows={4}
								size="small"
								placeholder="Ask a question…"
								value={inputValue}
								onChange={(e) => setInputValue(e.target.value)}
								onKeyDown={handleKeyDown}
								disabled={chatLoading}
								variant="outlined"
							/>
							<Tooltip title="Send (Enter)">
								<span>
									<IconButton
										color="primary"
										onClick={() => sendMessage(inputValue)}
										disabled={!inputValue.trim() || chatLoading}
									>
										<SendIcon />
									</IconButton>
								</span>
							</Tooltip>
						</Paper>
					</>
				)}
			</Box>
		</Box>
	);
};

export default ChatPanel;

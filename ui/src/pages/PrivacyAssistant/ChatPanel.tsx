import { useRef, useState, useEffect } from "react";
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
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useDispatch, useSelector } from "react-redux";
import {
	addChatMessage,
	applyUpdate,
	dismissUpdates,
	getAssistantPhase,
	getChatFollowups,
	getChatHistory,
	getChatLoading,
	getPendingUpdates,
	getSessionId,
	runChat,
} from "@/store/privacyAssistant/privacyAssistantSlice";
import { ChatUpdate } from "@/types/privacyAssistantTypes";

interface ChatPanelProps {
	open?: boolean;
	zIndex?: number;
}

const ANALYSING_PHASES = new Set(["scanning", "suggesting", "phase1_review"]);

const ChatPanel = ({ open = true, zIndex = 1400 }: ChatPanelProps) => {
	const dispatch = useDispatch();
	const assistantPhase = useSelector(getAssistantPhase);
	const sessionId = useSelector(getSessionId);
	const chatHistory = useSelector(getChatHistory);
	const chatFollowups = useSelector(getChatFollowups);
	const chatLoading = useSelector(getChatLoading);
	const pendingUpdates = useSelector(getPendingUpdates);
	const [inputValue, setInputValue] = useState("");
	const [minimized, setMinimized] = useState(true);
	const bottomRef = useRef<HTMLDivElement>(null);

	const isActive = assistantPhase === "phase2_review";
	const isAnalysing = ANALYSING_PHASES.has(assistantPhase);

	// Auto-expand when analysis completes; minimize when session resets
	useEffect(() => {
		if (isActive) setMinimized(false);
		if (assistantPhase === "idle") setMinimized(true);
	}, [assistantPhase]);

	useEffect(() => {
		bottomRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [chatHistory, chatLoading]);

	// Expand automatically when a new message arrives
	useEffect(() => {
		if (chatHistory.length > 0) setMinimized(false);
	}, [chatHistory.length]);

	const sendMessage = (text: string) => {
		if (!sessionId || !text.trim() || chatLoading) return;
		dispatch(addChatMessage({ role: "user", content: text }));
		setInputValue("");
		dispatch(runChat({ sessionId, message: text }) as any);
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

	const tabColor = isActive ? "#1e1b4b" : isAnalysing ? "#4338ca" : "#6b7280";

	return (
		<Box
			sx={{
				position: "fixed",
				right: 0,
				top: 64,
				bottom: 0,
				zIndex,
				overflow: "hidden",
				width: minimized ? 48 : 400,
				transition: "width 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
				pointerEvents: "none",
			}}
		>
			{/* Minimize tab — always visible as the leftmost 48px strip */}
			<Box
				onClick={() => setMinimized((v) => !v)}
				sx={{
					position: "absolute",
					left: 0,
					top: "50%",
					transform: "translateY(-50%)",
					width: 48,
					height: 120,
					bgcolor: tabColor,
					borderRadius: "8px 0 0 8px",
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					justifyContent: "center",
					gap: 1,
					cursor: "pointer",
					pointerEvents: "all",
					boxShadow: "-4px 0 12px rgba(0,0,0,0.25)",
					"&:hover": { filter: "brightness(1.2)" },
					transition: "background 0.2s",
					zIndex: 1,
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
					{minimized ? "Chat" : "Minimise"}
				</Typography>
				{minimized && pendingUpdates && pendingUpdates.length > 0 && (
					<Box
						sx={{
							position: "absolute",
							top: 6,
							right: 6,
							width: 10,
							height: 10,
							bgcolor: "#ef4444",
							borderRadius: "50%",
						}}
					/>
				)}
			</Box>

			{/* Main panel — sits to the right of the 48px tab */}
			<Box
				sx={{
					position: "absolute",
					left: 48,
					top: 0,
					bottom: 0,
					width: 352,
					display: "flex",
					flexDirection: "column",
					background: "rgba(10, 8, 35, 0.90)",
					backdropFilter: "blur(22px) saturate(1.6)",
					WebkitBackdropFilter: "blur(22px) saturate(1.6)",
					borderLeft: "1px solid rgba(255,255,255,0.07)",
					boxShadow: "-4px 0 40px rgba(0,0,0,0.45)",
					pointerEvents: "all",
				}}
			>
				{/* Header */}
				<Box className="chat-panel-header">
					<Typography variant="subtitle1" fontWeight={700}>
						Privacy Assistant
					</Typography>
					<Tooltip title="Minimise">
						<IconButton size="small" onClick={() => setMinimized(true)} sx={{ color: "white" }}>
							<ChevronRightIcon />
						</IconButton>
					</Tooltip>
				</Box>

				{/* Inactive / analysing placeholder */}
				{!isActive && (
					<Box
						sx={{
							flex: 1,
							display: "flex",
							flexDirection: "column",
							alignItems: "center",
							justifyContent: "center",
							p: 3,
							opacity: 0.65,
						}}
					>
						{isAnalysing ? (
							<>
								<CircularProgress size={28} sx={{ mb: 1.5, color: "rgba(255,255,255,0.6)" }} />
								<Typography variant="body2" textAlign="center" fontWeight={600} sx={{ color: "rgba(255,255,255,0.55)" }}>
									Analysis in progress…
								</Typography>
								<Typography variant="caption" textAlign="center" sx={{ mt: 0.5, color: "rgba(255,255,255,0.35)" }}>
									Chat will be ready once the scan completes.
								</Typography>
							</>
						) : (
							<>
								<ChatIcon sx={{ fontSize: 40, color: "rgba(255,255,255,0.25)", mb: 1.5 }} />
								<Typography variant="body2" textAlign="center" fontWeight={600} sx={{ color: "rgba(255,255,255,0.55)" }}>
									Chat not active
								</Typography>
								<Typography variant="caption" textAlign="center" sx={{ mt: 0.5, color: "rgba(255,255,255,0.35)" }}>
									Run a Privacy Assistant scan to enable the chat.
								</Typography>
							</>
						)}
					</Box>
				)}

				{/* Messages — only when active */}
				{isActive && (
					<>
						<Box className="chat-panel-messages">
							{chatHistory.length === 0 && (
								<Box className="chat-empty-state">
									<Typography variant="body2" sx={{ color: "rgba(255,255,255,0.5)", textAlign: "center" }}>
										Ask me anything about your dataset's privacy risks, the suggested techniques, or why a column was flagged.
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
									<Typography variant="body2" color="text.secondary" sx={{ ml: 1 }}>
										Thinking…
									</Typography>
								</Box>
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

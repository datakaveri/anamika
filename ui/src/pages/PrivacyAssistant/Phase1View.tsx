import {
	Alert,
	Box,
	Button,
	Chip,
	Divider,
	Typography,
} from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import ChatIcon from "@mui/icons-material/Chat";
import LinkIcon from "@mui/icons-material/Link";
import { useDispatch, useSelector } from "react-redux";
import {
	addChatMessage,
	getConfirmedIdentifiers,
	getPhase1Result,
	getSessionId,
	runChat,
	runSuggest,
	toggleIdentifier,
} from "@/store/privacyAssistant/privacyAssistantSlice";
import { IndividualCandidate } from "@/types/privacyAssistantTypes";

const CONFIDENCE_COLOR: Record<string, "error" | "warning" | "info"> = {
	high: "error",
	medium: "warning",
	low: "info",
};

interface Phase1ViewProps {
	onOpenChat: () => void;
}

const ColumnCard = ({
	candidate,
	confirmed,
	onToggle,
	onSendChat,
}: {
	candidate: IndividualCandidate;
	confirmed: boolean;
	onToggle: () => void;
	onSendChat: (msg: string) => void;
}) => {
	const chips = [
		{
			label: `Why was ${candidate.column} flagged?`,
			msg: `Why was ${candidate.column} flagged as an identifier?`,
		},
		{
			label: "Not sensitive here",
			msg: `Please remove ${candidate.column} from the identifier list. It is not personally identifying in this dataset.`,
		},
		{
			label: "Risk if kept?",
			msg: `What is the re-identification risk if I keep ${candidate.column} unchanged?`,
		},
	];

	return (
		<Box className={`pa-column-card ${confirmed ? "pa-column-card--confirmed" : ""}`}>
			<Box className="pa-column-card-header">
				{/*
				 * Every chip here is conditional: a rule-engine candidate carries a
				 * reason and suggested_techniques and none of category, confidence or
				 * action, so rendering them unguarded threw on `.replace` of
				 * undefined and took the whole review screen down with it.
				 */}
				<Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
					<Typography variant="subtitle1" fontWeight={600}>
						{candidate.column}
					</Typography>
					{candidate.category && (
						<Chip
							label={candidate.category.replace(/_/g, " ")}
							size="small"
							color={CONFIDENCE_COLOR[candidate.confidence] ?? "default"}
							variant="outlined"
						/>
					)}
					{candidate.confidence && (
						<Chip
							label={`${candidate.confidence} confidence`}
							size="small"
							variant="filled"
							color={CONFIDENCE_COLOR[candidate.confidence] ?? "default"}
							sx={{ opacity: 0.8 }}
						/>
					)}
				</Box>
				<Box sx={{ display: "flex", gap: 1 }}>
					<Button
						size="small"
						variant={confirmed ? "contained" : "outlined"}
						color="success"
						startIcon={<CheckIcon />}
						onClick={onToggle}
					>
						{confirmed ? "Confirmed" : "Confirm"}
					</Button>
					<Button
						size="small"
						variant="outlined"
						color="error"
						startIcon={<CloseIcon />}
						onClick={onToggle}
						disabled={!confirmed}
					>
						Not an identifier
					</Button>
				</Box>
			</Box>

			<Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1 }}>
				{candidate.action && (
					<>
						Suggested: <strong>{candidate.action.replace(/_/g, " ")}</strong> —{" "}
					</>
				)}
				{candidate.reason}
			</Typography>

			{/*
			 * The service's own technique recommendation, shown verbatim.
			 *
			 * It is the only place a candidate says what should be DONE to the
			 * column before the user confirms — the rule engine sends no `action`,
			 * so without this a free-text column read as "flagged, for something
			 * unspecified". Printed as given rather than parsed into a technique
			 * name: the string is prose ("free_text_anonymization (NER-based
			 * in-text redaction)") and Phase 2 is what actually assigns the field.
			 */}
			{candidate.suggested_techniques?.length > 0 && (
				<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mb: 1 }}>
					{candidate.suggested_techniques.map((technique) => (
						<Chip
							key={technique}
							label={technique}
							size="small"
							variant="outlined"
							color="primary"
						/>
					))}
				</Box>
			)}

			<Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
				{chips.map((chip) => (
					<Chip
						key={chip.label}
						label={chip.label}
						size="small"
						icon={<ChatIcon fontSize="small" />}
						onClick={() => onSendChat(chip.msg)}
						sx={{ cursor: "pointer" }}
						variant="outlined"
					/>
				))}
			</Box>
		</Box>
	);
};

const Phase1View = ({ onOpenChat }: Phase1ViewProps) => {
	const dispatch = useDispatch();
	const phase1Result = useSelector(getPhase1Result);
	const confirmedIdentifiers = useSelector(getConfirmedIdentifiers);
	const sessionId = useSelector(getSessionId);

	if (!phase1Result) return null;

	const handleSendChat = (msg: string) => {
		onOpenChat();
		dispatch(addChatMessage({ role: "user", content: msg }));
		if (sessionId) {
			dispatch(runChat({ sessionId, message: msg }) as any);
		}
	};

	const handleConfirm = () => {
		if (sessionId) {
			dispatch(runSuggest({ sessionId, confirmedIdentifiers }) as any);
		}
	};

	return (
		<Box className="pa-phase-view">
			<Box className="pa-phase-header">
				<Box>
					<Typography variant="h5" fontWeight={700}>
						Key Identifier Review
					</Typography>
					<Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
						We found <strong>{phase1Result.individual_candidates.length}</strong> columns that may identify individuals. Review and confirm below.
					</Typography>
				</Box>
				<Button variant="outlined" startIcon={<ChatIcon />} onClick={onOpenChat}>
					Ask assistant
				</Button>
			</Box>

			{phase1Result.notes.length > 0 && (
				<Alert severity="info" sx={{ mb: 2 }}>
					{phase1Result.notes.join(" ")}
				</Alert>
			)}

			{phase1Result.sensitive_parameters.length > 0 && (
				<Alert severity="warning" sx={{ mb: 2 }}>
					<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
						Sensitive parameters detected
					</Typography>
					{phase1Result.sensitive_parameters.map((sp) => (
						<Typography key={sp.column} variant="body2">
							<strong>{sp.column}</strong>: {sp.reason}
						</Typography>
					))}
				</Alert>
			)}

			{phase1Result.context_insights.length > 0 && (
				<Alert severity="warning" icon={<LinkIcon />} sx={{ mb: 2 }}>
					<Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
						Derived column relationships
					</Typography>
					{phase1Result.context_insights.map((ci, idx) => (
						<Typography key={idx} variant="body2">
							<strong>{ci.derived_column}</strong> is derived from <strong>{ci.source_column}</strong> — {ci.explanation}
						</Typography>
					))}
				</Alert>
			)}

			<Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, mb: 3 }}>
				{phase1Result.individual_candidates.map((candidate) => (
					<ColumnCard
						key={candidate.column}
						candidate={candidate}
						confirmed={confirmedIdentifiers.includes(candidate.column)}
						onToggle={() => dispatch(toggleIdentifier(candidate.column))}
						onSendChat={handleSendChat}
					/>
				))}
			</Box>

			{phase1Result.composite_candidates.length > 0 && (
				<>
					<Divider sx={{ mb: 2 }}>
						<Chip label="Composite re-identification risks" size="small" />
					</Divider>
					{phase1Result.composite_candidates.map((cc, idx) => (
						<Alert key={idx} severity="error" sx={{ mb: 1.5 }}>
							<Typography variant="body2" fontWeight={600}>
								{cc.columns.join(", ")}
							</Typography>
							<Typography variant="body2">{cc.risk}</Typography>
							<Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
								Suggestion: {cc.suggestion}
							</Typography>
						</Alert>
					))}
				</>
			)}

			<Box className="pa-confirm-bar">
				<Typography variant="body2" color="text.secondary">
					{confirmedIdentifiers.length} identifier{confirmedIdentifiers.length !== 1 ? "s" : ""} confirmed
				</Typography>
				<Button
					variant="contained"
					size="large"
					onClick={handleConfirm}
					disabled={confirmedIdentifiers.length === 0}
				>
					Confirm {confirmedIdentifiers.length} identifier{confirmedIdentifiers.length !== 1 ? "s" : ""} →
				</Button>
			</Box>
		</Box>
	);
};

export default Phase1View;

import { Route, Routes } from "react-router-dom";
import { FormComponent } from "@/components/pages";
import Navbar from "@/components/ReusableComponents/Navbar/Navbar";
import InferenceVisualizer from "@/pages/InferenceVisualizer";
import SpiderOverview from "@/pages/SpiderOverview";
import Publications from "@/pages/Publications";
import { Navigate } from "react-router-dom";
import ChatPanel from "@/pages/PrivacyAssistant/ChatPanel";
import { Box, Tooltip, Typography } from "@mui/material";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import { useDevAttestation } from "@/hooks/useDevAttestation";

// Privacy Assistant / chatbot are temporarily disabled for this build — flip
// this back to true to restore the live chat panel (see also the matching
// PRIVACY_ASSISTANT_ENABLED flag in KAnonymization.tsx).
const CHATBOT_ENABLED = true;

// Always-on chat panel: always visible, internally handles idle/active states
const GlobalChatPanel = () => {
	return <ChatPanel zIndex={1500} />;
};

// Non-interactive stand-in shown in the chat panel's place while disabled —
// keeps the same right-edge handle position so the layout doesn't shift.
const ComingSoonChatHandle = () => (
	<Box
		sx={{
			position: "fixed",
			right: 0,
			top: 64,
			zIndex: 1500,
			display: "flex",
			transform: "translateX(0)",
			pointerEvents: "none",
		}}
	>
		<Tooltip title="AI Privacy Assistant — coming soon" placement="left">
			<Box
				sx={{
					width: 48,
					pointerEvents: "auto",
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					justifyContent: "center",
					gap: 1,
					py: 2,
					bgcolor: "text.disabled",
					opacity: 0.6,
					borderRadius: "8px 0 0 8px",
					cursor: "default",
				}}
			>
				<AutoFixHighIcon sx={{ color: "#fff", fontSize: 20 }} />
				<Typography
					variant="caption"
					sx={{
						color: "#fff",
						writingMode: "vertical-rl",
						fontSize: "0.65rem",
						fontWeight: 600,
						letterSpacing: 0.5,
					}}
				>
					Coming Soon
				</Typography>
			</Box>
		</Tooltip>
	</Box>
);

const Router = () => {
	// No-op unless VITE_DEV_ATTESTATION=1 in a dev build; compiled out of
	// production bundles. See src/hooks/useDevAttestation.ts.
	useDevAttestation();

	return (
		<>
			<Navbar />
			{CHATBOT_ENABLED ? <GlobalChatPanel /> : <ComingSoonChatHandle />}
			<Routes>
				<Route path="/" element={<FormComponent />} />
				<Route path="/form" element={<FormComponent />} />

				<Route
					path="/inference_visualizer"
					element={<InferenceVisualizer />}
				/>
				<Route path="/overview" element={<SpiderOverview />} />
				<Route path="/publications" element={<Publications />} />
<Route path="/app" element={<Navigate to="/" replace />} />
			</Routes>
		</>
	);
};

export default Router;

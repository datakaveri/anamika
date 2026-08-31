import { Route, Routes } from "react-router-dom";
import { FormComponent } from "@/components/pages";
import Navbar from "@/components/ReusableComponents/Navbar/Navbar";
import InferenceVisualizer from "@/pages/InferenceVisualizer";
import SpiderOverview from "@/pages/SpiderOverview";
import Publications from "@/pages/Publications";
import { Navigate } from "react-router-dom";
import { PRIVACY_ASSISTANT_ENABLED } from "@/environments/environments";
import { useDevAttestation } from "@/hooks/useDevAttestation";
import { useFleetWarmup } from "@/hooks/useFleetWarmup";
import ChatPanel from "@/pages/PrivacyAssistant/ChatPanel";

const GlobalChatPanel = () => <ChatPanel zIndex={1500} />;

const Router = () => {
	// No-op unless VITE_DEV_ATTESTATION=1 in a dev build; compiled out of
	// production bundles. See src/hooks/useDevAttestation.ts.
	useDevAttestation();

	// Brings an enclave up while the user fills in config, so it is attested by
	// the time they submit. Silently inert if the middleware has no /fleet/warm.
	useFleetWarmup();

		return (
			<>
				<Navbar />
				{PRIVACY_ASSISTANT_ENABLED ? <GlobalChatPanel /> : null}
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

import { Route, Routes } from "react-router-dom";
import { FormComponent } from "@/components/pages";
import Navbar from "@/components/ReusableComponents/Navbar/Navbar";
import InferenceVisualizer from "@/pages/InferenceVisualizer";
import SpiderOverview from "@/pages/SpiderOverview";
import Publications from "@/pages/Publications";
import DocsPage from "@/pages/Docs/DocsPage";
import { DEFAULT_DOC_SLUG } from "@/pages/Docs/docsContent";
import DevOcrPage from "@/pages/DevOcr/DevOcrPage";
import { Navigate } from "react-router-dom";
import { PRIVACY_ASSISTANT_ENABLED } from "@/environments/environments";
import { useDevAttestation } from "@/hooks/useDevAttestation";
import ChatPanel from "@/pages/PrivacyAssistant/ChatPanel";

const GlobalChatPanel = () => <ChatPanel zIndex={1500} />;

const Router = () => {
	// No-op unless VITE_DEV_ATTESTATION=1 in a dev build; compiled out of
	// production bundles. See src/hooks/useDevAttestation.ts.
	useDevAttestation();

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
				<Route path="/docs" element={<Navigate to={`/docs/${DEFAULT_DOC_SLUG}`} replace />} />
				<Route path="/docs/:slug" element={<DocsPage />} />
				{/* Developer mode only; the page shows a locked notice otherwise. */}
				<Route path="/dev/ocr" element={<DevOcrPage />} />
<Route path="/app" element={<Navigate to="/" replace />} />
			</Routes>
		</>
	);
};

export default Router;

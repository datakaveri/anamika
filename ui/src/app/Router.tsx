import { Route, Routes } from "react-router-dom";
import { FormComponent } from "@/components/pages";
import Navbar from "@/components/ReusableComponents/Navbar/Navbar";
import InferenceVisualizer from "@/pages/InferenceVisualizer";
import SpiderOverview from "@/pages/SpiderOverview";
import Publications from "@/pages/Publications";
import { Navigate } from "react-router-dom";
import ChatPanel from "@/pages/PrivacyAssistant/ChatPanel";

// Always-on chat panel: always visible, internally handles idle/active states
const GlobalChatPanel = () => {
	return <ChatPanel zIndex={1500} />;
};

const Router = () => {
	return (
		<>
			<Navbar />
			<GlobalChatPanel />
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

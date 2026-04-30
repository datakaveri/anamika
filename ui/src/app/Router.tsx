import { Route, Routes } from "react-router-dom";
import { FormComponent } from "@/components/pages";
import Navbar from "@/components/ReusableComponents/Navbar/Navbar";
import InferenceVisualizer from "@/pages/InferenceVisualizer";
import SpiderOverview from "@/pages/SpiderOverview";
import Publications from "@/pages/Publications";
import { Navigate } from "react-router-dom";

const Router = () => {
	return (
		<>
			<Navbar />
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
